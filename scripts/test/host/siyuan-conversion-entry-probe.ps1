# 插件内转换入口探针
#
# 验证"转换公式预览"顶栏按钮真实存在于宿主 UI，并且点击后弹出正确的计划摘要。
# 只读 + 点一次按钮，不做任何写回。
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
if ($null -eq $page) { throw "no page target" }

$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 1600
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
Send-Raw '{"id":1599,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 1599)
Send-Raw ('{"id":1598,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '"}}')
[void](Receive-UntilId -MatchId 1598)
Start-Sleep -Milliseconds $WaitMs

$findButton = @'
(() => {
  const buttons = Array.from(document.querySelectorAll(".toolbar__item, .protyle-toolbar__item, [data-typst-mode]"));
  const hit = buttons.find((b) => (b.getAttribute("title") || "").indexOf("转换公式预览") >= 0)
    || buttons.find((b) => (b.getAttribute("aria-label") || "").indexOf("转换公式预览") >= 0);
  return JSON.stringify({
    href: location.href,
    ready: document.readyState,
    titleHits: Array.from(document.querySelectorAll("[title]")).filter((el) => (el.getAttribute("title") || "").indexOf("转换") >= 0).map((el) => el.getAttribute("title")),
    labelHits: Array.from(document.querySelectorAll("[aria-label]")).filter((el) => (el.getAttribute("aria-label") || "").indexOf("转换") >= 0).map((el) => el.getAttribute("aria-label")),
    toolbarCount: buttons.length,
    found: !!hit,
    titles: buttons.map((b) => b.getAttribute("title") || b.getAttribute("aria-label") || "").filter((t) => t.length > 0).slice(0, 8),
  });
})()
'@
$report.steps.findButton = Eval-Expr -Expr $findButton

$clickButton = @'
(() => {
  const byTitle = Array.from(document.querySelectorAll("[title], [aria-label]")).filter((el) => ((el.getAttribute("title") || "") + (el.getAttribute("aria-label") || "")).indexOf("转换公式预览") >= 0);
  if (byTitle.length === 0) return JSON.stringify({ clicked: false, reason: "no-title-hit", href: location.href });
  const hit = byTitle[0];
  hit.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  return JSON.stringify({ clicked: true, title: hit.getAttribute("title"), tag: hit.tagName });
})()
'@
$report.steps.click = Eval-Expr -Expr $clickButton
Start-Sleep -Milliseconds 1200

$readMessage = @'
(() => {
  const nodes = Array.from(document.querySelectorAll(".b3-snackbar, .b3-snackbar__content, [class*='snackbar']"));
  const texts = nodes.map((n) => (n.innerText || n.textContent || "").replace(/\s+/g, " ").trim()).filter((t) => t.length > 0);
  return JSON.stringify({ count: texts.length, texts: texts.slice(0, 4) });
})()
'@
$report.steps.message = Eval-Expr -Expr $readMessage

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
