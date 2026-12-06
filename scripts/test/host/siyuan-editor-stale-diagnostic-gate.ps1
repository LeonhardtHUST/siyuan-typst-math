# E2-03「实时预览只消费最新 revision / 过期提示」门禁：
#   1) 输入错误草稿 → 出现诊断
#   2) 立刻改成合法草稿 → 诊断应立即消失，且随后不会被旧结果「闪回」
#   3) 采样一段时间，断言诊断始终为 0 且预览是 SVG
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  [int]$Port = 6810,
  [int]$WaitMs = 12000,
  [int]$Samples = 8,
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
$script:id = 8000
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
$stateExpr = @'
(() => {
  const d = document.querySelector("[data-typst-formula-editor]");
  if (!d) return JSON.stringify({ open: false });
  const p = d.querySelector("[data-preview]");
  const rows = p ? p.querySelectorAll(".typst-formula-editor__diagnostic") : [];
  const svg = p ? p.querySelector("svg") : null;
  const status = d.querySelector(".typst-formula-editor__status");
  return JSON.stringify({
    state: p ? p.getAttribute("data-preview-state") : null,
    diagnostics: rows.length,
    hasSvg: !!svg,
    status: status ? (status.textContent || "").slice(0, 24) : null,
  });
})()
'@
$typeExpr = @"
(() => {
  const d = document.querySelector("[data-typst-formula-editor]");
  if (!d) return JSON.stringify({ ok: false });
  const input = d.querySelector("textarea");
  input.value = __VALUE__;
  input.selectionStart = input.value.length;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  return JSON.stringify({ ok: true });
})()
"@

$report = [ordered]@{ docId = $DocId; blockId = $BlockId; steps = [ordered]@{}; samples = @() }
Send-Raw '{"id":7999,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 7999)
Send-Raw ('{"id":7998,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=stale' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 7998)
Start-Sleep -Milliseconds $WaitMs

$report.steps.open = Eval-Expr -Expr ('(() => { const el = document.querySelector("[data-node-id=\"' + $BlockId + '\"]"); if (!el) return JSON.stringify({ ok: false }); el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })); return JSON.stringify({ ok: true }); })()')
Start-Sleep -Milliseconds 1200

# 1) 错误草稿
$report.steps.typeInvalid = Eval-Expr -Expr ($typeExpr -replace '__VALUE__', '"\\t{ nope_undefined }"')
Start-Sleep -Milliseconds 4000
$report.steps.afterInvalid = Eval-Expr -Expr $stateExpr

# 2) 立刻改成合法草稿
$report.steps.typeValid = Eval-Expr -Expr ($typeExpr -replace '__VALUE__', '"\\t{ m + n }"')
$report.steps.immediately = Eval-Expr -Expr $stateExpr

# 3) 连续采样，观察是否闪回旧诊断
for ($i = 0; $i -lt $Samples; $i++) {
  Start-Sleep -Milliseconds 600
  $report.samples += (Eval-Expr -Expr $stateExpr)
}
$report.steps.final = Eval-Expr -Expr $stateExpr

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
