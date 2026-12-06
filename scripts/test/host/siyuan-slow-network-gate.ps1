# 慢网络首屏门禁
#
# 目的：验证「慢网络/反代下首次初始化时长」是否在 180s 预算内（E1-04/M1-02 的未测项）。
#
# 做法：CDP 对页面禁用缓存 + 限速（默认 1MiB/s、100ms 延迟），导航到含 Typst 公式的文档，
# 轮询直到出现已提交的 SVG（容器 shadow 内有 svg）或诊断面板，记录耗时与资源计数。
#
# 注意：
#   - 限速只作用于页面 target；worker 的 fetch 通常共享同一网络栈，若观察到资产未受限速影响
#     （耗时接近本地满速），说明本次没有真正覆盖慢网络，需要在结论里标注。
#   - 56MB 资产（23 字体 + 2 wasm）在 1MiB/s 下理论约 56s。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [int]$Port = 6810,
  [int]$DownloadBytesPerSec = 1048576,
  [int]$LatencyMs = 100,
  [int]$MaxWaitSeconds = 200,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }

$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
if ($null -eq $page) { throw "no page target" }

$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 1200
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
function Call-Cmd { param([string]$Method, [hashtable]$Params)
  $script:id += 1
  $payload = @{ id = $script:id; method = $Method; params = $Params } | ConvertTo-Json -Depth 8 -Compress
  Send-Raw $payload
  return Receive-UntilId -MatchId $script:id
}
function Eval-Expr { param([string]$Expr)
  $script:id += 1
  $payload = @{ id = $script:id; method = "Runtime.evaluate"; params = @{ expression = $Expr; returnByValue = $true; awaitPromise = $true } } | ConvertTo-Json -Depth 8 -Compress
  Send-Raw $payload
  $r = Receive-UntilId -MatchId $script:id
  if ($null -ne $r -and $null -ne $r.result -and $null -ne $r.result.result) { return $r.result.result.value }
  return $null
}

$probe = @'
(() => {
  const scope = Array.from(document.querySelectorAll(".protyle-wysiwyg")).find((w) => w.querySelector('[data-type="NodeMathBlock"], span[data-type="inline-math"]'))
    || document.querySelector(".protyle-wysiwyg") || document;
  const containers = Array.from(scope.querySelectorAll("[data-typst-preview]"));
  const withSvg = containers.filter((c) => c.shadowRoot && c.shadowRoot.querySelector("svg"));
  const withDiag = containers.filter((c) => c.shadowRoot && c.shadowRoot.querySelector("[data-typst-diagnostic]"));
  const blocks = Array.from(scope.querySelectorAll('[data-type="NodeMathBlock"]'));
  const res = performance.getEntriesByType("resource").map((e) => e.name).filter((n) => n.indexOf("/plugins/siyuan-typst-plugin-next/") >= 0);
  const fonts = res.filter((n) => n.indexOf("/fonts/") >= 0).length;
  const wasm = res.filter((n) => n.indexOf("/wasm/") >= 0).length;
  return JSON.stringify({
    containers: containers.length,
    withSvg: withSvg.length,
    withDiag: withDiag.length,
    claimed: blocks.filter((b) => b.hasAttribute("data-render-typst")).length,
    layouts: blocks.map((b) => b.getAttribute("data-typst-layout")),
    resources: { total: res.length, fonts: fonts, wasm: wasm },
    style: !!document.getElementById("siyuan-typst-plugin-next-style"),
  });
})()
'@

$report = [ordered]@{ docId = $DocId; throttling = @{ downloadBytesPerSec = $DownloadBytesPerSec; latencyMs = $LatencyMs }; samples = @() }

Call-Cmd -Method "Page.enable" -Params @{} | Out-Null
Call-Cmd -Method "Network.enable" -Params @{} | Out-Null
Call-Cmd -Method "Network.setCacheDisabled" -Params @{ cacheDisabled = $true } | Out-Null
Call-Cmd -Method "Network.emulateNetworkConditions" -Params @{
  offline = $false; latency = $LatencyMs; downloadThroughput = $DownloadBytesPerSec; uploadThroughput = 262144
} | Out-Null

$started = Get-Date
Call-Cmd -Method "Page.navigate" -Params @{ url = "http://127.0.0.1:$Port/?id=$DocId" } | Out-Null

$done = $false
while (((Get-Date) - $started).TotalSeconds -lt $MaxWaitSeconds) {
  Start-Sleep -Milliseconds 4000
  $state = Eval-Expr -Expr $probe
  $elapsed = [int]((Get-Date) - $started).TotalSeconds
  if ($null -ne $state) {
    $parsed = $state | ConvertFrom-Json
    $report.samples += [ordered]@{ at = $elapsed; state = $parsed }
    if ($parsed.withSvg -ge 1 -or $parsed.withDiag -ge 1) { $done = $true; break }
  }
}

$report.elapsedSeconds = [int]((Get-Date) - $started).TotalSeconds
$report.completed = $done
$report.sampleCount = $report.samples.Count

# 关闭限速与禁用缓存，避免影响后续测试
Call-Cmd -Method "Network.emulateNetworkConditions" -Params @{
  offline = $false; latency = 0; downloadThroughput = -1; uploadThroughput = -1
} | Out-Null
Call-Cmd -Method "Network.setCacheDisabled" -Params @{ cacheDisabled = $false } | Out-Null

$json = $report | ConvertTo-Json -Depth 12
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
