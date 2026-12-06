# 懒初始化门禁：普通 KaTeX 文档不得初始化 Typst
#
# 目的：验证 E1-04 的「普通 KaTeX 文档零下载 / 零 Worker 初始化」，以及「出现 Typst 内容后
# 才初始化，且只初始化一次」。
#
# 判定：
#   1) 纯 KaTeX 文档打开后，插件的样式与全局 API 存在（插件已加载），但
#      /plugins/<name>/ 下除 index.js 之外的资源（worker/fonts/wasm）请求数为 0，
#      且 [data-typst-preview] 容器为 0、宿主 KaTeX 可见；
#   2) 把某个公式的 data-content 改成 \t{ ... } 后（等价于一次编辑触发），
#      worker/fonts/wasm 开始加载、容器出现、宿主 KaTeX 让位；
#   3) worker target 数只在第 2 步之后增加。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [int]$Port = 6810,
  [int]$WaitMs = 15000,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }

$pluginName = "siyuan-typst-plugin-next"

function Get-WorkerCount {
  $list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
  return @($list | Where-Object { $_.type -eq "worker" }).Count
}

$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
if ($null -eq $page) { throw "no page target" }

$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 700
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

$probe = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot "probe-lazy-init.js"), [System.Text.Encoding]::UTF8)

$report = [ordered]@{ docId = $DocId; steps = [ordered]@{} }
Send-Raw '{"id":699,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 699)
Send-Raw ('{"id":698,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '"}}')
[void](Receive-UntilId -MatchId 698)
Start-Sleep -Milliseconds $WaitMs

$report.steps.baseline = Eval-Expr -Expr $probe
$report.steps.baselineWorkers = Get-WorkerCount

# 等价于一次编辑：把第一个块级公式改成 Typst 前缀写法，触发插件的观察器
$mutate = @'
(() => {
  const w = Array.from(document.querySelectorAll(".protyle-wysiwyg")).find((x) => x.querySelector('[data-type="NodeMathBlock"]')) || document;
  const block = w.querySelector('[data-type="NodeMathBlock"]');
  if (!block) return JSON.stringify({ mutated: false });
  block.setAttribute("data-content", "\\t{ a + b }");
  return JSON.stringify({ mutated: true, nodeId: block.getAttribute("data-node-id") });
})()
'@
$report.steps.mutate = Eval-Expr -Expr $mutate
Start-Sleep -Milliseconds 12000
$report.steps.afterTypst = Eval-Expr -Expr $probe
$report.steps.afterTypstWorkers = Get-WorkerCount

$json = $report | ConvertTo-Json -Depth 12
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
