# E3-01「改宏只失效相关结果」门禁（真机）：
#   1) 预设里有宏 RRset，公式 A 用 RRset、公式 B 不用；
#   2) 改 RRset 的值 → reload → A 必须重新编译（内容变了），B 的渲染键不变（缓存命中由键保证）。
# 判定用 `__typstNextPresets.state()` 与两条公式的渲染状态。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockWithMacro,
  [Parameter(Mandatory=$true)][string]$BlockWithoutMacro,
  [int]$Port = 6810,
  [int]$WaitMs = 12000,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }
$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 8600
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
$report = [ordered]@{ docId = $DocId; steps = [ordered]@{} }
Send-Raw '{"id":8599,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 8599)
Send-Raw ('{"id":8598,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=preset' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 8598)
Start-Sleep -Milliseconds $WaitMs

$probe = @"
(() => {
  const read = (id) => {
    const el = document.querySelector('[data-node-id="' + id + '"]');
    if (!el) return null;
    const c = el.querySelector('[data-typst-preview]');
    const svg = c && c.shadowRoot ? c.shadowRoot.querySelector('svg') : null;
    return { layout: el.getAttribute('data-typst-layout'), hasSvg: !!svg, renderKey: (el.getAttribute('data-render-typst') || '').slice(0, 24) };
  };
  return JSON.stringify({
    withMacro: read('$BlockWithMacro'),
    withoutMacro: read('$BlockWithoutMacro'),
    preset: window.__typstNextPresets ? window.__typstNextPresets.state() : null,
  });
})()
"@
$report.steps.before = Eval-Expr -Expr $probe

$report.steps.reload = Eval-Expr -Expr 'window.__typstNextPresets && window.__typstNextPresets.reload().then((r) => JSON.stringify(r))'
Start-Sleep -Milliseconds 4000
$report.steps.after = Eval-Expr -Expr $probe

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
