# Electron 桌面壳的卸载/重启用门禁（E1-04『Web/桌面验证』的桌面一侧）。
# 全程在页面上下文里调用内核 API（同源 + 已登录），避免 https 自签证书问题。
param(
  [int]$CdpPort = 9333,
  [string]$PackageName = "siyuan-typst-plugin-next",
  [int]$WaitMs = 6000,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }
$list = Invoke-RestMethod -Uri "http://127.0.0.1:$CdpPort/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
if ($null -eq $page) { throw "no page target" }
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 7000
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

$stateProbe = @'
(() => {
  const roots = Array.from(document.querySelectorAll('.protyle-wysiwyg'));
  const blocks = roots.flatMap((r) => Array.from(r.querySelectorAll('div[data-type="NodeMathBlock"]')));
  const inlines = roots.flatMap((r) => Array.from(r.querySelectorAll('span[data-type~="inline-math"]')));
  return JSON.stringify({
    style: !!document.querySelector('#siyuan-typst-plugin-next-style'),
    modeApi: typeof window.__typstNextRenderMode,
    roots: roots.length,
    containers: document.querySelectorAll('[data-typst-preview]').length,
    claimed: document.querySelectorAll('[data-render-typst]').length,
    measured: document.querySelectorAll('[data-typst-layout="measured"]').length,
    svgs: Array.from(document.querySelectorAll('[data-typst-preview]')).filter((c) => c.shadowRoot && c.shadowRoot.querySelector('svg')).length,
    blocks: blocks.length,
    inlines: inlines.length,
  });
})()
'@

$toggle = @"
(async () => {
  const token = window.siyuan && window.siyuan.config && window.siyuan.config.api ? window.siyuan.config.api.token : '';
  const enabled = __ENABLED__;
  const response = await fetch('/api/petal/setPetalEnabled', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Token ' + token },
    body: JSON.stringify({ packageName: '$PackageName', enabled }),
  });
  const json = await response.json().catch(() => ({}));
  return JSON.stringify({ status: response.status, code: json.code, msg: json.msg });
})()
"@

$report = [ordered]@{ cdpPort = $CdpPort; packageName = $PackageName; steps = [ordered]@{} }
$report.steps.rendered = Eval-Expr -Expr $stateProbe

$report.steps.disableCall = Eval-Expr -Expr ($toggle -replace '__ENABLED__', 'false')
Start-Sleep -Milliseconds $WaitMs
$report.steps.afterDisable = Eval-Expr -Expr $stateProbe

$report.steps.enableCall = Eval-Expr -Expr ($toggle -replace '__ENABLED__', 'true')
Start-Sleep -Milliseconds ($WaitMs + 4000)
$report.steps.afterEnable = Eval-Expr -Expr $stateProbe

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
