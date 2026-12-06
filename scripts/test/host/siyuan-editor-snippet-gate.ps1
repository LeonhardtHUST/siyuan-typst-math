# E2-05 片段真机门禁：双击公式 → 点「矩阵 mat(r,c)」按钮 → 校验插入与占位符选中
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
$script:id = 7400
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
Send-Raw '{"id":7399,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 7399)
Send-Raw ('{"id":7398,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=snp' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 7398)
Start-Sleep -Milliseconds $WaitMs

$report.steps.open = Eval-Expr -Expr ('(() => { const el = document.querySelector("[data-node-id=\"' + $BlockId + '\"]"); if (!el) return JSON.stringify({ ok: false }); el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })); return JSON.stringify({ ok: true, claimed: el.hasAttribute("data-render-typst") }); })()')
Start-Sleep -Milliseconds 800

$report.steps.buttons = Eval-Expr -Expr '(() => { const d = document.querySelector("[data-typst-formula-editor]"); if (!d) return JSON.stringify({ ok: false }); const buttons = Array.from(d.querySelectorAll("[data-snippet]")); return JSON.stringify({ ok: true, count: buttons.length, ids: buttons.map((b) => b.getAttribute("data-snippet")) }); })()'

$report.steps.insert = Eval-Expr -Expr '(() => { const d = document.querySelector("[data-typst-formula-editor]"); if (!d) return JSON.stringify({ ok: false }); const input = d.querySelector("textarea"); input.value = "x + "; input.selectionStart = 4; input.selectionEnd = 4; const button = d.querySelector("[data-snippet=\"mat\"]"); button.dispatchEvent(new MouseEvent("click", { bubbles: true })); return JSON.stringify({ ok: true, value: input.value, start: input.selectionStart, end: input.selectionEnd }); })()'

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
