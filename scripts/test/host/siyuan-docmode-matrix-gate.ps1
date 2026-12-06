# E2-01 优先级矩阵门禁：全局档位 × 文档三态
#
# 四个组合各测一次（每次重新导航以避免缓存/旧的 rescan 影响）：
#   A. 全局 katex-first + 文档跟随      → 应走宿主 KaTeX
#   B. 全局 typst-first + 文档跟随      → 应走插件 Typst
#   C. 全局 typst-first + 文档强制 KaTeX → 应走宿主 KaTeX（文档覆盖全局）
#   D. 全局 katex-first + 文档强制 Typst → 应走插件 Typst（文档覆盖全局）
#
# 用例内容 `frac(1, 2)`：在 Typst 下是合法公式、在 KaTeX 下是非法 LaTeX → 两类渲染可明确区分。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [int]$Port = 6810,
  [int]$WaitMs = 9000,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }

$conf = Get-Content (Join-Path $WorkRoot "ws2\conf\conf.json") -Raw | ConvertFrom-Json
$headers = @{ Authorization = "Token $($conf.api.token)"; "Content-Type" = "application/json" }
function Set-DocAttrs {
  param([hashtable]$Attrs)
  $body = @{ id = $DocId; attrs = $Attrs } | ConvertTo-Json -Compress -Depth 5
  Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/attr/setBlockAttrs" -Method Post -Headers $headers -Body $body -TimeoutSec 30 | Out-Null
}

$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 3000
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
function Navigate-Doc {
  $script:id += 1
  $nid = $script:id
  Send-Raw ('{"id":' + $nid + ',"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=' + [guid]::NewGuid().ToString("N").Substring(0,8) + '"}}')
  [void](Receive-UntilId -MatchId $nid)
  Start-Sleep -Milliseconds $WaitMs
}

$stateProbe = @"
(() => {
  const block = document.querySelector('[data-node-id="$BlockId"]');
  const container = block ? block.querySelector('[data-typst-preview]') : null;
  const svg = container && container.shadowRoot ? container.shadowRoot.querySelector('svg') : null;
  return JSON.stringify({
    claimed: block ? block.hasAttribute('data-render-typst') : null,
    hasContainer: !!container,
    hasSvg: !!svg,
    hasKatex: block ? !!block.querySelector('.katex') : null,
    layout: block ? block.getAttribute('data-typst-layout') : null,
    globalMode: window.__typstNextRenderMode ? window.__typstNextRenderMode.get() : null,
  });
})()
"@

$report = [ordered]@{ docId = $DocId; blockId = $BlockId; phases = [ordered]@{} }
Send-Raw '{"id":2999,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 2999)

$scenarios = @(
  @{ name = "A_follow_katexFirst"; global = "katex-first"; attrs = @{ "custom-typstmath" = $null; "custom-katexmath" = $null }; expect = "katex" },
  @{ name = "B_follow_typstFirst"; global = "typst-first"; attrs = @{ "custom-typstmath" = $null; "custom-katexmath" = $null }; expect = "typst" },
  @{ name = "C_docForcedKatex_globalTypstFirst"; global = "typst-first"; attrs = @{ "custom-typstmath" = $null; "custom-katexmath" = "1" }; expect = "katex" },
  @{ name = "D_docForcedTypst_globalKatexFirst"; global = "katex-first"; attrs = @{ "custom-typstmath" = "1"; "custom-katexmath" = $null }; expect = "typst" }
)

foreach ($scenario in $scenarios) {
  Set-DocAttrs -Attrs $scenario.attrs
  # 先导航一次拿到页面，再设全局档位（API 只在页面里存在），然后重新导航让首屏就按目标档位渲染。
  Navigate-Doc
  [void](Eval-Expr -Expr "window.__typstNextRenderMode && window.__typstNextRenderMode.set('$($scenario.global)')")
  Start-Sleep -Milliseconds 1500
  Navigate-Doc
  $state = Eval-Expr -Expr $stateProbe
  $report.phases[$scenario.name] = [ordered]@{
    globalMode = $scenario.global
    expect = $scenario.expect
    state = $state
  }
}

# 收尾：恢复跟随 + katex-first，避免留下改动
Set-DocAttrs -Attrs @{ "custom-typstmath" = $null; "custom-katexmath" = $null }
[void](Eval-Expr -Expr "window.__typstNextRenderMode && window.__typstNextRenderMode.set('katex-first')")

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
