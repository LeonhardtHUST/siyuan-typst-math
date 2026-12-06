# 多窗口（同一内核、两个页面标签）门禁
#
# 目的：验证 M1-05 的一部分——两个前端标签同时打开文档时，各自独立渲染；
# 停用插件时两边都恢复宿主 KaTeX；重新启用时两边都恢复 Typst 渲染，且互不串扰。
#
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test/host/siyuan-multiwindow-gate.ps1 `
#     -DocIdA <docId1> -DocIdB <docId2> -WorkRoot "D:\...\tmp\siyuan-host-20261124" -Port 6810 -OutFile out.json
param(
  [Parameter(Mandatory=$true)][string]$DocIdA,
  [Parameter(Mandatory=$true)][string]$DocIdB,
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [int]$Port = 6810,
  [int]$WaitMs = 18000,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }

$conf = Get-Content (Join-Path $WorkRoot "ws2\conf\conf.json") -Raw | ConvertFrom-Json
$headers = @{ Authorization = "Token $($conf.api.token)"; "Content-Type" = "application/json" }
$kernel = "http://127.0.0.1:$Port"
$probePath = Join-Path $PSScriptRoot "probe-doc-state.js"
$probe = [System.IO.File]::ReadAllText($probePath, [System.Text.Encoding]::UTF8)

function Get-Pages {
  $list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
  return @($list | Where-Object { $_.type -eq "page" })
}
function Get-WorkerCount {
  $list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
  return @($list | Where-Object { $_.type -eq "worker" }).Count
}

# 在一个 target 上完成"导航 → 等待 → 读取状态"，每次用独立连接（一个 target 同时只接受一个客户端）
function Invoke-OnPage {
  param($Page, [string]$Url, [int]$Wait)
  $ws = New-Object System.Net.WebSockets.ClientWebSocket
  $ct = [System.Threading.CancellationToken]::None
  $ws.ConnectAsync([Uri]$Page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
  $buffer = New-Object byte[] 262144
  $id = 0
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
  try {
    if ($Url -ne "") {
      $id += 1
      Send-Raw ('{"id":' + $id + ',"method":"Page.navigate","params":{"url":"' + $Url + '"}}')
      [void](Receive-UntilId -MatchId $id)
      Start-Sleep -Milliseconds $Wait
    }
    $id += 1
    $payload = @{ id = $id; method = "Runtime.evaluate"; params = @{ expression = $probe; returnByValue = $true; awaitPromise = $true } } | ConvertTo-Json -Depth 8 -Compress
    Send-Raw $payload
    $r = Receive-UntilId -MatchId $id
    if ($null -ne $r -and $null -ne $r.result -and $null -ne $r.result.result) { return $r.result.result.value }
    return $null
  } finally {
    try { $ws.Dispose() } catch {}
  }
}

function Set-Petal { param([bool]$Enabled)
  $body = @{ packageName = "siyuan-typst-plugin-next"; enabled = $Enabled; app = "multiwindow-probe" } | ConvertTo-Json -Compress
  return (Invoke-RestMethod -Uri "$kernel/api/petal/setPetalEnabled" -Method Post -Headers $headers -Body $body -TimeoutSec 20).code
}

function Select-Pages {
  $pages = Get-Pages
  $a = @($pages | Where-Object { $_.url -like "*$DocIdA*" }) | Select-Object -First 1
  $b = @($pages | Where-Object { $_.url -like "*$DocIdB*" -and $_.id -ne $a.id }) | Select-Object -First 1
  if ($null -eq $a) { $a = $pages[0] }
  if ($null -eq $b) { $b = @($pages | Where-Object { $_.id -ne $a.id }) | Select-Object -First 1 }
  if ($null -eq $b) { throw "需要两个页面标签（第二窗口），当前只有一个" }
  return @($a, $b)
}

$report = [ordered]@{ docA = $DocIdA; docB = $DocIdB; steps = [ordered]@{} }

$pages = Select-Pages
$tabA = $pages[0]
$tabB = $pages[1]
$report.steps.tabAId = $tabA.id
$report.steps.tabBId = $tabB.id

$urlA = "http://127.0.0.1:$Port/?id=$DocIdA"
$urlB = "http://127.0.0.1:$Port/?id=$DocIdB"

$report.steps.renderedA = Invoke-OnPage -Page $tabA -Url $urlA -Wait $WaitMs
$report.steps.renderedB = Invoke-OnPage -Page $tabB -Url $urlB -Wait $WaitMs
$report.steps.workersRendered = Get-WorkerCount

$report.steps.unloadCode = Set-Petal -Enabled $false
Start-Sleep -Milliseconds 6000
$report.steps.unloadedA = Invoke-OnPage -Page $tabA -Url "" -Wait 0
$report.steps.unloadedB = Invoke-OnPage -Page $tabB -Url "" -Wait 0
$report.steps.workersUnloaded = Get-WorkerCount

$report.steps.reenableCode = Set-Petal -Enabled $true
Start-Sleep -Milliseconds 14000
$report.steps.reenabledA = Invoke-OnPage -Page $tabA -Url "" -Wait 0
$report.steps.reenabledB = Invoke-OnPage -Page $tabB -Url "" -Wait 0
$report.steps.workersFinal = Get-WorkerCount

$json = $report | ConvertTo-Json -Depth 12
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
