# Electron 桌面壳探针：连到 Electron 的 CDP（默认 9333），执行表达式文件或直接表达式。
param(
  [Parameter(Mandatory=$true)][string]$ExprFile,
  [int]$CdpPort = 9333,
  [string]$Match = "",
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }
$list = Invoke-RestMethod -Uri "http://127.0.0.1:$CdpPort/json/list" -TimeoutSec 10
$pages = @($list | Where-Object { $_.type -eq "page" })
if ($Match -ne "") { $pages = @($pages | Where-Object { $_.url -like "*$Match*" }) }
$page = $pages | Select-Object -First 1
if ($null -eq $page) { throw "no page target on $CdpPort" }

$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$expr = [System.IO.File]::ReadAllText($ExprFile, [System.Text.Encoding]::UTF8)
$payload = @{ id = 1; method = "Runtime.evaluate"; params = @{ expression = $expr; returnByValue = $true; awaitPromise = $true } } | ConvertTo-Json -Depth 8 -Compress
$bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
$ws.SendAsync((New-Object System.ArraySegment[byte] -ArgumentList @(,$bytes)), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).GetAwaiter().GetResult() | Out-Null

$value = $null
while ($true) {
  $sb = New-Object System.Text.StringBuilder
  while ($true) {
    $recv = $ws.ReceiveAsync((New-Object System.ArraySegment[byte] -ArgumentList @(,$buffer)), $ct).GetAwaiter().GetResult()
    if ($recv.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Close) { break }
    [void]$sb.Append([System.Text.Encoding]::UTF8.GetString($buffer, 0, $recv.Count))
    if ($recv.EndOfMessage) { break }
  }
  $msg = $null
  try { $msg = ($sb.ToString() | ConvertFrom-Json) } catch { continue }
  if ($null -ne $msg.id -and $msg.id -eq 1) {
    if ($null -ne $msg.result -and $null -ne $msg.result.result) { $value = $msg.result.result.value }
    break
  }
}
$text = if ($null -eq $value) { "" } else { [string]$value }
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $text, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
