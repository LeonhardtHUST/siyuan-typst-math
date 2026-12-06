param(
  [string]$OutFile = "",
  [string]$ExprFile = "",
  [string]$Match = ""
)

$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }

$targets = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = $null
if ($Match -ne "") { $page = @($targets | Where-Object { $_.type -eq "page" -and $_.url -like ("*" + $Match + "*") }) | Select-Object -First 1 }
if ($null -eq $page) { $page = @($targets | Where-Object { $_.type -eq "page" }) | Select-Object -First 1 }
if ($null -eq $page) { throw "no page target" }

$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null

$buffer = New-Object byte[] 262144

function Send-Raw {
  param([string]$Json)
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($Json)
  $seg = New-Object System.ArraySegment[byte] -ArgumentList @(,$bytes)
  $ws.SendAsync($seg, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).GetAwaiter().GetResult() | Out-Null
}

function Receive-UntilId {
  param([int]$MatchId)
  while ($true) {
    $sb = New-Object System.Text.StringBuilder
    while ($true) {
      $seg = New-Object System.ArraySegment[byte] -ArgumentList @(,$buffer)
      $recv = $ws.ReceiveAsync($seg, $ct).GetAwaiter().GetResult()
      if ($recv.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Close) { return $null }
      [void]$sb.Append([System.Text.Encoding]::UTF8.GetString($buffer, 0, $recv.Count))
      if ($recv.EndOfMessage) { break }
    }
    $msg = $null
    try { $msg = ($sb.ToString() | ConvertFrom-Json) } catch { continue }
    if ($null -ne $msg.id -and $msg.id -eq $MatchId) { return $msg }
  }
}

if ($ExprFile -eq "") { throw "ExprFile required" }
$expr = [System.IO.File]::ReadAllText($ExprFile, [System.Text.Encoding]::UTF8)
$payload = @{ id = 11; method = "Runtime.evaluate"; params = @{ expression = $expr; returnByValue = $true; awaitPromise = $true } } | ConvertTo-Json -Depth 8 -Compress
Send-Raw $payload
$eval = Receive-UntilId -MatchId 11

$value = $null
if ($null -ne $eval -and $null -ne $eval.result -and $null -ne $eval.result.result) { $value = $eval.result.result.value }
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, [string]$value, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output $value
