# 诊断：为什么「编辑公式」点了没出现对话框（捕获异常/console.error）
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
$script:id = 4200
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
  $payload = @{ id = $script:id; method = "Runtime.evaluate"; params = @{ expression = $Expr; returnByValue = $true; awaitPromise = $true } } | ConvertTo-Json -Depth 8 -Compress
  Send-Raw $payload
  $r = Receive-UntilId -MatchId $script:id
  if ($null -ne $r -and $null -ne $r.result -and $null -ne $r.result.result) { return $r.result.result.value }
  return $null
}

$report = [ordered]@{ docId = $DocId; steps = [ordered]@{} }
Send-Raw '{"id":4199,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 4199)
Send-Raw ('{"id":4198,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=dbg' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 4198)
Start-Sleep -Milliseconds $WaitMs

$hook = @'
(() => {
  window.__errs = [];
  window.addEventListener("error", (e) => window.__errs.push("onerror: " + (e.message || "")));
  window.addEventListener("unhandledrejection", (e) => window.__errs.push("rejection: " + String(e.reason && (e.reason.stack || e.reason.message) || e.reason)));
  const original = console.error;
  console.error = function (...args) {
    window.__errs.push("console.error: " + args.map((a) => { try { return typeof a === "string" ? a : (a && a.stack) || JSON.stringify(a); } catch { return String(a); } }).join(" "));
    return original.apply(console, args);
  };
  return JSON.stringify({ hooked: true });
})()
'@
$report.steps.hook = Eval-Expr -Expr $hook

$openBlockMenu = @"
(() => {
  const block = document.querySelector('[data-node-id="$BlockId"]');
  const rect = block.getBoundingClientRect();
  const opts = { bubbles: true, clientX: rect.left + 5, clientY: rect.top + 5 };
  block.dispatchEvent(new MouseEvent('mouseover', opts));
  const icon = document.querySelector('.protyle-gutters button[data-type="NodeMathBlock"]');
  if (!icon) return JSON.stringify({ ok: false });
  icon.dispatchEvent(new MouseEvent('click', opts));
  return JSON.stringify({ ok: true });
})()
"@
$report.steps.openBlockMenu = Eval-Expr -Expr $openBlockMenu
Start-Sleep -Milliseconds 900
$clickItem = @'
(() => {
  const items = Array.from(document.querySelectorAll(".b3-menu__item, [class*='menu__item']"));
  const norm = (el) => (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  const hit = items.find((el) => norm(el).indexOf("编辑公式") === 0 && norm(el).length < 40);
  if (!hit) return JSON.stringify({ clicked: false });
  hit.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  return JSON.stringify({ clicked: true });
})()
'@
$report.steps.clickItem = Eval-Expr -Expr $clickItem
Start-Sleep -Milliseconds 1500
$report.steps.errors = Eval-Expr -Expr 'JSON.stringify((window.__errs || []).slice(-8))'
$report.steps.dialog = Eval-Expr -Expr 'JSON.stringify({ open: !!document.querySelector("[data-typst-formula-editor]"), bodyChildren: document.body.children.length })'

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
