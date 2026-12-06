# E2-02/E2-05 编辑器撤销/重做门禁：输入两次 → Ctrl+Z 回退 → Ctrl+Shift+Z 前进
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  [int]$Port = 6810,
  [int]$WaitMs = 12000,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }
$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 8400
function Send-Raw { param([string]$Json)
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($Json)
  $ws.SendAsync((New-Object System.ArraySegment[byte] -ArgumentList @(,$bytes)), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).GetAwaiter().GetResult() | Out-Null
}
function Receive-UntilId { param([int]$MatchId)
  while ($true) {
    $sb = New-Object System.Text.StringBuilder
    while ($true) {
      $recv = $ws.ReceiveAsync((New-Object System.ArraySegment[byte] -ArgumentList @(,$buffer)), $ct).GetAwaiter().GetResult()
      if ($recv.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Close) { return $null }
      [void]$sb.Append([System.Text.Encoding]::UTF8.GetString($buffer, 0, $recv.Count))
      if ($recv.EndOfMessage) { break }
    }
    $msg = $null
    try { $msg = ($sb.ToString() | ConvertFrom-Json) } catch { continue }
    if ($null -ne $msg.id -and $msg.id -eq $MatchId) { return $msg }
  }
  return $null
}
function Eval-Expr { param([string]$Expr)
  $script:id += 1
  $nid = $script:id
  $payload = @{ id = $nid; method = "Runtime.evaluate"; params = @{ expression = $Expr; returnByValue = $true; awaitPromise = $true } } | ConvertTo-Json -Depth 8 -Compress
  Send-Raw $payload
  $r = Receive-UntilId -MatchId $nid
  if ($null -ne $r -and $null -ne $r.result -and $null -ne $r.result.result) { return $r.result.result.value }
  return $null
}
$report = [ordered]@{ docId = $DocId; blockId = $BlockId; steps = [ordered]@{} }
Send-Raw '{"id":8399,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 8399)
Send-Raw ('{"id":8398,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=undo' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 8398)
Start-Sleep -Milliseconds $WaitMs

$report.steps.open = Eval-Expr -Expr ('(() => { const el = document.querySelector("[data-node-id=\"' + $BlockId + '\"]"); if (!el) return JSON.stringify({ ok: false }); el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })); return JSON.stringify({ ok: true }); })()')
Start-Sleep -Milliseconds 1000

$typeExpr = @"
(() => {
  const d = document.querySelector("[data-typst-formula-editor]");
  if (!d) return JSON.stringify({ ok: false });
  const input = d.querySelector("textarea");
  input.value = __VALUE__;
  input.selectionStart = input.value.length;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  return JSON.stringify({ ok: true, value: input.value });
})()
"@
$keyExpr = @"
(() => {
  const d = document.querySelector("[data-typst-formula-editor]");
  const input = d.querySelector('textarea');
  input.dispatchEvent(new KeyboardEvent('keydown', { key: '__KEY__', ctrlKey: true, shiftKey: __SHIFT__, bubbles: true, cancelable: true }));
  return JSON.stringify({ value: input.value, start: input.selectionStart, end: input.selectionEnd });
})()
"@
$report.steps.type1 = Eval-Expr -Expr ($typeExpr -replace '__VALUE__', '"x + 12"')
Start-Sleep -Milliseconds 400
$report.steps.type2 = Eval-Expr -Expr ($typeExpr -replace '__VALUE__', '"x + 123"')
Start-Sleep -Milliseconds 400
$report.steps.undo1 = Eval-Expr -Expr ($keyExpr -replace '__KEY__', 'z' -replace '__SHIFT__', 'false')
$report.steps.undo2 = Eval-Expr -Expr ($keyExpr -replace '__KEY__', 'z' -replace '__SHIFT__', 'false')
$report.steps.redo = Eval-Expr -Expr ($keyExpr -replace '__KEY__', 'z' -replace '__SHIFT__', 'true')

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
