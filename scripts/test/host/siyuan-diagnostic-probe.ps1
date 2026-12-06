# 诊断面板探针（E1-05 真机）
#
# 验证：编译错误时，面板里显示的是**用户公式相对位置**（`<用户公式 行:列-行:列>`），
# 而不是 worker 虚拟路径 `/project/.jobs/job-N.typ` 的模板坐标。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [int]$Port = 6810,
  [int]$WaitMs = 14000,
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
$script:id = 2200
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

$probe = @'
(() => {
  const scope = Array.from(document.querySelectorAll(".protyle-wysiwyg")).find((w) => w.querySelector('[data-typst-preview]'))
    || document.querySelector(".protyle-wysiwyg") || document;
  const containers = Array.from(scope.querySelectorAll("[data-typst-preview]"));
  const panels = containers.map((c) => {
    const sr = c.shadowRoot;
    const diag = sr ? sr.querySelector("[data-typst-diagnostic]") : null;
    return {
      status: diag ? diag.getAttribute("data-typst-diagnostic") : null,
      text: ((diag ? diag.textContent : sr ? sr.textContent : "") || "").replace(/\s+/g, " ").slice(0, 220),
    };
  }).filter((panel) => panel.status !== null || panel.text.length > 0);
  return JSON.stringify({ href: location.href, containers: containers.length, panels });
})()
'@

$report = [ordered]@{ docId = $DocId; steps = [ordered]@{} }
Send-Raw '{"id":2199,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 2199)
Send-Raw ('{"id":2198,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '"}}')
[void](Receive-UntilId -MatchId 2198)
Start-Sleep -Milliseconds $WaitMs
$report.steps.state = Eval-Expr -Expr $probe

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
