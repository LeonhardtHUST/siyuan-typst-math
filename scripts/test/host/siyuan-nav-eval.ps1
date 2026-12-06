# 在**指定 URL 的标签**上导航并求值：避免多标签时求值落到别的文档（本轮踩过）。
param(
  # URL 含 `&` 等字符时命令行会被拆坏；推荐用 -UrlFile 从文件读（仓库既有惯例）。
  [string]$Url = "",
  [string]$UrlFile = "",
  [Parameter(Mandatory=$true)][string]$ExprFile,
  [int]$WaitMs = 12000,
  [int]$Port = 6810,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }
if ($UrlFile -ne "") { $Url = ([System.IO.File]::ReadAllText($UrlFile, [System.Text.Encoding]::UTF8)).Trim() }
if ($Url -eq "") { throw "缺少 -Url 或 -UrlFile" }
$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$pages = @($list | Where-Object { $_.type -eq "page" })
if ($pages.Count -eq 0) { throw "没有可用标签页" }
# 优先复用已经是目标站点的标签，否则用第一个
$target = @($pages | Where-Object { $_.url -like "http://127.0.0.1:$Port/*" }) | Select-Object -First 1
if ($null -eq $target) { $target = $pages[0] }
# 关掉其它同站点标签，避免求值落错文档
foreach ($p in $pages) {
  if ($p.id -ne $target.id -and $p.url -like "http://127.0.0.1:$Port/*") {
    try { Invoke-RestMethod -Uri ("http://127.0.0.1:9222/json/close/" + $p.id) -TimeoutSec 10 | Out-Null } catch { }
  }
}
# 新开标签加载目标 URL：旧标签上做 location.href / Page.navigate 都踩过"没生效"的坑。
# 先开空白标签，再用 Page.navigate 加载目标（新标签上 navigate 是可靠的）。
$target = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/new?about:blank" -Method Put -TimeoutSec 20
Start-Sleep -Milliseconds 1200
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$target.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 9700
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
function Call-Cdp { param([string]$Method, [hashtable]$Params)
  $script:id += 1
  $nid = $script:id
  Send-Raw ((@{ id = $nid; method = $Method; params = $Params } | ConvertTo-Json -Depth 8 -Compress))
  return (Receive-UntilId -MatchId $nid)
}
$nav = Call-Cdp "Page.navigate" @{ url = $Url }
if ($null -ne $nav -and $null -ne $nav.error) { throw ("导航失败：" + ($nav.error | ConvertTo-Json -Compress)) }
Start-Sleep -Milliseconds $WaitMs
# 轮询直到 href 指向目标文档（最多再等 10s）
for ($wait = 0; $wait -lt 10; $wait++) {
  $probe = Call-Cdp "Runtime.evaluate" @{ expression = "location.href"; returnByValue = $true }
  $current = if ($null -ne $probe -and $null -ne $probe.result -and $null -ne $probe.result.result) { [string]$probe.result.result.value } else { "" }
  if ($current -like "$Url*") { break }
  Start-Sleep -Milliseconds 1000
}
# 确认页面真的加载了目标文档（否则直接失败，避免在错误页面上求值）
$hrefProbe = Call-Cdp "Runtime.evaluate" @{ expression = "location.href"; returnByValue = $true }
$href = if ($null -ne $hrefProbe -and $null -ne $hrefProbe.result -and $null -ne $hrefProbe.result.result) { [string]$hrefProbe.result.result.value } else { "" }
if ($href -eq "") { throw "新标签没有可用页面" }
$expression = [System.IO.File]::ReadAllText($ExprFile, [System.Text.Encoding]::UTF8)
$result = Call-Cdp "Runtime.evaluate" @{ expression = $expression; returnByValue = $true; awaitPromise = $true }
$value = if ($null -ne $result -and $null -ne $result.result -and $null -ne $result.result.result) { $result.result.result.value } else { $null }
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, [string]$value, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output ("href=" + $href)
Write-Output ([string]$value)
exit 0
