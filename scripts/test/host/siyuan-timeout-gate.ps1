# 硬超时与重建门禁（M1-03 的一部分）
#
# 目的：真实宿主里验证「单次编译 30s 硬超时 → 失败可见（诊断/回退）+ 会话重建 + 恢复」。
#
# 做法：在页面脚本之前注入 Worker 包装，**丢弃第一条 result 消息**（并 stopImmediatePropagation，
# 插件收不到），等价于"worker 不再应答"。客户端 30s 后应判定 compile-timeout：
#   1) 受影响的公式出现可见诊断或回退标记（不是永久空白/挂起）；
#   2) 下一次请求会重建 Worker 会话（worker target 增加）；
#   3) 后续编辑能正常渲染（恢复）。
#
# 注意：这是**故障注入**，不是真实编译超时；真实长编译的超时行为需要慢机器或超大源，未覆盖。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [int]$Port = 6810,
  [int]$TimeoutWaitMs = 70000,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }

function Get-WorkerCount {
  $list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
  return @($list | Where-Object { $_.type -eq "worker" }).Count
}
function Get-WorkerIds {
  $list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
  return (@($list | Where-Object { $_.type -eq "worker" } | ForEach-Object { $_.id }) | Sort-Object) -join ","
}

$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
if ($null -eq $page) { throw "no page target" }

$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 524288
$script:id = 900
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

$hook = @'
(() => {
  try {
    window.__typstDropLog = [];
    const RealWorker = window.Worker;
    window.__typstDropResults = true;
    window.__typstDroppedCount = 0;
    function Wrapped(url, opts) {
      const w = new RealWorker(url, opts);
      w.addEventListener("message", function (ev) {
        const data = ev.data || {};
        if (window.__typstDropResults && data.kind === "result") {
          window.__typstDroppedCount += 1;
          window.__typstDropLog.push({ dropped: true, size: JSON.stringify(data).length });
          ev.stopImmediatePropagation();
        }
      }, true);
      return w;
    }
    Wrapped.prototype = RealWorker.prototype;
    window.Worker = Wrapped;
  } catch (e) {
    window.__typstDropLog = [{ hookError: String(e && e.message) }];
  }
})()
'@

$report = [ordered]@{ docId = $DocId; steps = [ordered]@{} }
Send-Raw '{"id":898,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 898)
$hookMsg = @{ id = 897; method = "Page.addScriptToEvaluateOnNewDocument"; params = @{ source = $hook } } | ConvertTo-Json -Depth 6 -Compress
Send-Raw $hookMsg
[void](Receive-UntilId -MatchId 897)

$report.steps.workersBefore = Get-WorkerCount
$report.steps.workerIdsBefore = Get-WorkerIds
Send-Raw ('{"id":896,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '"}}')
[void](Receive-UntilId -MatchId 896)

Start-Sleep -Milliseconds 8000
$report.steps.afterDrop = Eval-Expr -Expr 'JSON.stringify({droppedCount: window.__typstDroppedCount||0})'
Start-Sleep -Milliseconds $TimeoutWaitMs
$report.steps.afterTimeout = Eval-Expr -Expr $probe
$report.steps.workersAfterTimeout = Get-WorkerCount
$report.steps.workerIdsAfterTimeout = Get-WorkerIds

# 恢复阶段：停止丢弃，再用合法的 \t{ ... } 形状改内容（保持前缀/后缀不变），验证重建后能渲染
$mutate = @'
(() => {
  window.__typstDropResults = false;
  const w = Array.from(document.querySelectorAll(".protyle-wysiwyg")).find((x) => x.querySelector('[data-type="NodeMathBlock"]')) || document;
  const block = w.querySelector('[data-type="NodeMathBlock"]');
  if (!block) return JSON.stringify({ mutated: false });
  block.setAttribute("data-content", "\\t{ a + b + 1 }");
  return JSON.stringify({ mutated: true, content: block.getAttribute("data-content") });
})()
'@
$report.steps.mutate = Eval-Expr -Expr $mutate
Start-Sleep -Milliseconds 15000
$report.steps.afterRecovery = Eval-Expr -Expr $probe
$report.steps.workersAfterRecovery = Get-WorkerCount
$report.steps.workerIdsAfterRecovery = Get-WorkerIds
$report.steps.dropLog = Eval-Expr -Expr 'JSON.stringify(window.__typstDropLog||[])'

$json = $report | ConvertTo-Json -Depth 12
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
