# 探测宿主在"文档属性变更"时广播什么消息（用于实现跨视图同步）
#
# 做法：在页面里 hook window.siyuan.ws.onmessage，记录 cmd 与 payload 摘要；
# 然后由内核 API 改一次文档属性，读取记录。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [int]$Port = 6810,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }
$conf = Get-Content (Join-Path $WorkRoot "ws2\conf\conf.json") -Raw | ConvertFrom-Json
$headers = @{ Authorization = "Token $($conf.api.token)"; "Content-Type" = "application/json" }

$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 3300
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

$report = [ordered]@{ docId = $DocId; steps = [ordered]@{} }
Send-Raw '{"id":3299,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 3299)
Send-Raw ('{"id":3298,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=probe' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 3298)
Start-Sleep -Milliseconds 12000

$hook = @'
(() => {
  try {
    window.__wsLog = [];
    const ws = window.siyuan && window.siyuan.ws;
    if (!ws) return JSON.stringify({ hooked: false, hasSiyuan: !!window.siyuan });
    const original = ws.onmessage;
    ws.onmessage = function (event) {
      try {
        const data = JSON.parse(event.data);
        if (data && data.cmd) {
          window.__wsLog.push({ cmd: data.cmd, ids: (data.data || []).map ? (data.data || []).map((d) => d.id).slice(0, 3) : undefined, hasAttr: JSON.stringify(data).indexOf("custom-") >= 0 });
        }
      } catch (e) { window.__wsLog.push({ cmd: "parse-error" }); }
      return original ? original.call(this, event) : undefined;
    };
    return JSON.stringify({ hooked: true });
  } catch (e) {
    return JSON.stringify({ hooked: false, error: String(e) });
  }
})()
'@
$report.steps.hook = Eval-Expr -Expr $hook

# 触发一次属性变更
$body = @{ id = $DocId; attrs = @{ "custom-katexmath" = "1"; "custom-typstmath" = $null } } | ConvertTo-Json -Compress
Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/attr/setBlockAttrs" -Method Post -Headers $headers -Body $body -TimeoutSec 30 | Out-Null
Start-Sleep -Milliseconds 2500
$report.steps.wsLog = Eval-Expr -Expr 'JSON.stringify((window.__wsLog || []).slice(-12))'

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
