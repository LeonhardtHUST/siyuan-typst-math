# 严格 CSP 夹具门禁（对当前产物）
#
# 目的：用仓库自带的 loopback 夹具宿主（严格 CSP：script-src 无 unsafe-eval，但允许 wasm-unsafe-eval）
# 验证**当前 dist 产物**能否加载插件并渲染全部固定案例。
#
# 注意：夹具是 mock 宿主，不等于真实 SiYuan；它只证明"产物在严格 CSP 下可运行"。
param(
  [int]$FixturePort = 8098,
  [int]$WaitMs = 12000,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }

$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$pattern = ":$FixturePort"
$page = @($list | Where-Object { $_.type -eq "page" -and $_.url -like "*$pattern*" }) | Select-Object -First 1
if ($null -eq $page) { $page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1 }
if ($null -eq $page) { throw "no page target" }

$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 2400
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

$report = [ordered]@{ fixturePort = $FixturePort; steps = [ordered]@{} }
Send-Raw '{"id":2399,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 2399)
Send-Raw ('{"id":2398,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $FixturePort + '/"}}')
[void](Receive-UntilId -MatchId 2398)
Start-Sleep -Milliseconds 6000

$report.steps.ready = Eval-Expr -Expr 'JSON.stringify({ ready: !!(window.__pluginFixture && __pluginFixture.ready), href: location.href })'
$report.steps.add = Eval-Expr -Expr 'JSON.stringify(__pluginFixture.api.addCases())'
Start-Sleep -Milliseconds $WaitMs
$report.steps.summary = Eval-Expr -Expr '(() => { const s = __pluginFixture.api.summary(); return JSON.stringify({ ready: s.ready, csp: s.cspMode, hostMode: s.hostMode, errors: (s.errors || []).slice(0, 3), cases: s.cases.map((c) => ({ id: c.caseId, nodes: c.nodeCount, shadow: ((c.nodes[0] || {}).shadow || {}).present === true, svgs: (((c.nodes[0] || {}).shadow || {}).svgs || []).length })) }); })()'

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
