# E1-03 宿主反例：迟到的渲染结果不得覆盖新源
#
# 设计：
#   1) 页面脚本前注入 Worker 包装，**扣住第一条 result**（stopImmediatePropagation + 暂存），
#      并暴露 window.__releaseHeldResult() 用于稍后把它"补发"给插件；
#   2) 打开文档，公式 A 的编译结果被扣住 → A 不会渲染；
#   3) 把内容改成 B → B 的编译结果正常返回 → B 渲染；
#   4) 补发 A 的迟到结果 → 若实现正确，客户端应按 jobId/generation 丢弃它，DOM 仍属 B。
#
# 判别依据：A 与 B 的 SVG viewBox 不同（A=`a + b` 约 29×11，B=`mat(1,2;3,4)` 约 38×32）。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  [string]$ContentA = '\t{ a + b }',
  [string]$ContentB = '\t{ mat(1, 2; 3, 4) }',
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [int]$Port = 6810,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }

$conf = Get-Content (Join-Path $WorkRoot "ws2\conf\conf.json") -Raw | ConvertFrom-Json
$headers = @{ Authorization = "Token $($conf.api.token)"; "Content-Type" = "application/json" }
function Set-BlockContent {
  param([string]$Content)
  $body = @{ id = $BlockId; dataType = "markdown"; data = ('$$' + "`n" + $Content + "`n" + '$$') } | ConvertTo-Json -Compress
  $response = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/block/updateBlock" -Method Post -Headers $headers -Body $body -TimeoutSec 30
  if ($response.code -ne 0) { throw "updateBlock failed: $($response.msg)" }
}

$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 2600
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

$hook = @'
(() => {
  try {
    const RealWorker = window.Worker;
    window.__heldResult = null;
    window.__heldOnce = false;
    window.__heldCount = 0;
    function Wrapped(url, opts) {
      const worker = new RealWorker(url, opts);
      worker.addEventListener("message", function (event) {
        const data = event.data || {};
        if (data.kind === "result" && !window.__heldOnce) {
          window.__heldOnce = true;
          window.__heldResult = data;
          window.__heldCount += 1;
          event.stopImmediatePropagation();
        }
      }, true);
      window.__releaseHeldResult = function () {
        if (window.__heldResult === null) return 0;
        const data = window.__heldResult;
        window.__heldResult = null;
        worker.dispatchEvent(new MessageEvent("message", { data }));
        return 1;
      };
      return worker;
    }
    Wrapped.prototype = RealWorker.prototype;
    window.Worker = Wrapped;
  } catch (error) {
    window.__heldError = String(error && error.message);
  }
})()
'@

$stateProbe = @"
(() => {
  const block = document.querySelector('[data-node-id="$BlockId"]');
  const container = block ? block.querySelector('[data-typst-preview]') : null;
  const svg = container && container.shadowRoot ? container.shadowRoot.querySelector('svg') : null;
  return JSON.stringify({
    content: block ? (block.getAttribute('data-content') || '') : null,
    claimed: block ? block.hasAttribute('data-render-typst') : null,
    layout: block ? block.getAttribute('data-typst-layout') : null,
    viewBox: svg ? svg.getAttribute('viewBox') : null,
    hasDiag: !!(container && container.shadowRoot && container.shadowRoot.querySelector('[data-typst-diagnostic]')),
    held: window.__heldCount,
  });
})()
"@

$report = [ordered]@{ docId = $DocId; blockId = $BlockId; steps = [ordered]@{} }
Send-Raw '{"id":2599,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 2599)
$hookMsg = @{ id = 2598; method = "Page.addScriptToEvaluateOnNewDocument"; params = @{ source = $hook } } | ConvertTo-Json -Depth 6 -Compress
Send-Raw $hookMsg
[void](Receive-UntilId -MatchId 2598)

Set-BlockContent -Content $ContentA
Send-Raw ('{"id":2597,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '"}}')
[void](Receive-UntilId -MatchId 2597)
Start-Sleep -Milliseconds 12000
$report.steps.afterA = Eval-Expr -Expr $stateProbe

Set-BlockContent -Content $ContentB
Start-Sleep -Milliseconds 8000
$report.steps.afterB = Eval-Expr -Expr $stateProbe

$report.steps.release = Eval-Expr -Expr 'JSON.stringify({ released: window.__releaseHeldResult ? window.__releaseHeldResult() : -1 })'
# 释放后高频采样：若迟到结果真的被提交，会先看到 A 的几何（约 29x11）再被 B 覆盖。
$samples = @()
for ($i = 0; $i -lt 10; $i++) {
  Start-Sleep -Milliseconds 150
  $samples += (Eval-Expr -Expr $stateProbe)
}
$report.steps.afterReleaseSamples = $samples
Start-Sleep -Milliseconds 2500
$report.steps.afterRelease = Eval-Expr -Expr $stateProbe

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
