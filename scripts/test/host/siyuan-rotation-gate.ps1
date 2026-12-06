# 换池门禁：连续编译达到 rotateAfter(400) 后会自动换 Worker 会话
#
# 判定：页面不重载的前提下，plugin 的 worker target **身份发生变化**（旧 id 消失、新 id 出现），
# 且换池后渲染仍然正确（最后一次内容能正常提交）。
#
# 说明：WorkerClient 在每次收到 worker 终止性回执时 completed += 1，达到 rotateAfter 时
# closeSession("rotated") + startSession()。被 abort 的排队任务不会产生回执、不计数，
# 因此改动间隔必须大于一次编译耗时，否则实际编译次数远少于改动次数。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [int]$Port = 6810,
  [int]$Iterations = 420,
  [int]$IntervalMs = 400,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }

function Get-WorkerIds {
  $list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
  return @($list | Where-Object { $_.type -eq "worker" } | ForEach-Object { $_.id })
}

$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
if ($null -eq $page) { throw "no page target" }

$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 1000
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
}
function Eval-Expr { param([string]$Expr)
  $script:id += 1
  $payload = @{ id = $script:id; method = "Runtime.evaluate"; params = @{ expression = $Expr; returnByValue = $true; awaitPromise = $true } } | ConvertTo-Json -Depth 8 -Compress
  Send-Raw $payload
  $r = Receive-UntilId -MatchId $script:id
  if ($null -ne $r -and $null -ne $r.result -and $null -ne $r.result.result) { return $r.result.result.value }
  return $null
}

$probe = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot "probe-doc-state.js"), [System.Text.Encoding]::UTF8)
$report = [ordered]@{ docId = $DocId; iterations = $Iterations; intervalMs = $IntervalMs; steps = [ordered]@{} }

Send-Raw '{"id":998,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 998)
Send-Raw ('{"id":997,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '"}}')
[void](Receive-UntilId -MatchId 997)
Start-Sleep -Milliseconds 15000

$report.steps.initialWorkers = (Get-WorkerIds) -join ","
$report.steps.initialState = Eval-Expr -Expr $probe

$loop = @"
(() => {
  window.__rot = { n: 0, done: false, lastError: null };
  const tick = () => {
    if (!window.__rot) return;
    const w = Array.from(document.querySelectorAll('.protyle-wysiwyg')).find((x) => x.querySelector('[data-type="NodeMathBlock"]'));
    const block = w ? w.querySelector('[data-type="NodeMathBlock"]') : null;
    if (!block) { window.__rot.done = true; return; }
    window.__rot.n += 1;
    try {
      block.setAttribute('data-content', '\\t{ a + ' + window.__rot.n + ' }');
    } catch (e) { window.__rot.lastError = String(e && e.message); }
    if (window.__rot.n >= $Iterations) { window.__rot.done = true; clearInterval(window.__rot.timer); return; }
  };
  window.__rot.timer = setInterval(tick, $IntervalMs);
  return JSON.stringify({ started: true, interval: $IntervalMs, target: $Iterations });
})()
"@
$report.steps.loopStart = Eval-Expr -Expr $loop
Start-Sleep -Milliseconds 1500
$report.steps.firstMutationCheck = Eval-Expr -Expr 'JSON.stringify((() => { const b = Array.from(document.querySelectorAll("[data-type=\"NodeMathBlock\"]"))[0]; return b ? { content: (b.getAttribute("data-content")||"").slice(0,20), claimed: b.hasAttribute("data-render-typst") } : null; })())'

# 轮询进度；每 15s 记录 worker 身份，便于观察换池发生的时刻
$samples = @()
$deadline = (Get-Date).AddSeconds(($Iterations * $IntervalMs / 1000.0) + 90)
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 15000
  $progress = Eval-Expr -Expr 'JSON.stringify({ n: window.__rot ? window.__rot.n : -1, done: window.__rot ? window.__rot.done : null })'
  $ids = (Get-WorkerIds) -join ","
  $samples += [ordered]@{ at = (Get-Date).ToString("HH:mm:ss"); progress = $progress; workerIds = $ids }
  $parsed = $progress | ConvertFrom-Json
  if ($null -ne $parsed.done -and $parsed.done -eq $true) { break }
}
$report.steps.samples = $samples

Start-Sleep -Milliseconds 20000
$report.steps.finalWorkers = (Get-WorkerIds) -join ","
$report.steps.finalState = Eval-Expr -Expr $probe

$json = $report | ConvertTo-Json -Depth 12
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
