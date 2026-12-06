# E2-03 括号跳转与选区包裹门禁：Alt+J 跳到配对括号；Ctrl+B 用括号包住选区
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
$script:id = 8200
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
Send-Raw '{"id":8199,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 8199)
Send-Raw ('{"id":8198,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=brk' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 8198)
Start-Sleep -Milliseconds $WaitMs

$report.steps.open = Eval-Expr -Expr ('(() => { const el = document.querySelector("[data-node-id=\"' + $BlockId + '\"]"); if (!el) return JSON.stringify({ ok: false }); el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })); return JSON.stringify({ ok: true }); })()')
Start-Sleep -Milliseconds 1000

# Alt+J 跳到配对括号
$report.steps.jump = Eval-Expr -Expr '(() => { const d = document.querySelector("[data-typst-formula-editor]"); if (!d) return JSON.stringify({ ok: false }); const input = d.querySelector("textarea"); input.value = "frac(1, 2)"; input.selectionStart = 5; input.selectionEnd = 5; input.dispatchEvent(new KeyboardEvent("keydown", { key: "j", altKey: true, bubbles: true, cancelable: true })); return JSON.stringify({ ok: true, start: input.selectionStart, end: input.selectionEnd, selected: input.value.slice(input.selectionStart, input.selectionEnd) }); })()'

# Ctrl+B 包裹选区
$report.steps.wrap = Eval-Expr -Expr '(() => { const d = document.querySelector("[data-typst-formula-editor]"); if (!d) return JSON.stringify({ ok: false }); const input = d.querySelector("textarea"); input.value = "x + y"; input.selectionStart = 4; input.selectionEnd = 5; input.dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true, bubbles: true, cancelable: true })); return JSON.stringify({ ok: true, value: input.value, start: input.selectionStart, end: input.selectionEnd }); })()'

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
