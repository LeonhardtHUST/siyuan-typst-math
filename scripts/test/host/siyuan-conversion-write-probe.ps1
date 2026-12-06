# 插件内转换写回探针（真机，两步确认）
#
# 流程：导航到文档 → 等渲染 → 点一次"转换公式预览"（只预览）→ 再点一次（写入）
#      → 等待 → 读块内容与 DOM 状态。
# 只用于门禁；不改任何插件代码。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  [int]$Port = 6810,
  [int]$WaitMs = 14000,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }

$conf = Get-Content "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124\ws2\conf\conf.json" -Raw | ConvertFrom-Json
$headers = @{ Authorization = "Token $($conf.api.token)"; "Content-Type" = "application/json" }
function Read-BlockContent {
  $response = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/block/getBlockKramdown" -Method Post -Headers $headers -Body (@{ id = $BlockId } | ConvertTo-Json -Compress) -TimeoutSec 30
  $matched = [regex]::Match([string]$response.data.kramdown, "(?s)^\s*\$\$\r?\n(.*?)\r?\n\$\$")
  if (-not $matched.Success) { throw "not a block math node" }
  return $matched.Groups[1].Value
}

$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 1800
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

$domState = @"
(() => {
  const block = document.querySelector('[data-node-id="$BlockId"]');
  const container = block ? block.querySelector('[data-typst-preview]') : null;
  return JSON.stringify({
    found: !!block,
    content: block ? (block.getAttribute('data-content') || '') : null,
    claimed: block ? block.hasAttribute('data-render-typst') : null,
    layout: block ? block.getAttribute('data-typst-layout') : null,
    containerSvg: !!(container && container.shadowRoot && container.shadowRoot.querySelector('svg')),
    diagnostic: block && block.querySelector('[data-typst-diagnostic]') ? true : false,
    text: block ? ((block.innerText || '').replace(/\s+/g, ' ').slice(0, 40)) : null,
  });
})()
"@

$clickExpr = @'
(() => {
  const hits = Array.from(document.querySelectorAll("[title], [aria-label]")).filter((el) => ((el.getAttribute("title") || "") + (el.getAttribute("aria-label") || "")).indexOf("转换公式预览") >= 0);
  if (hits.length === 0) return JSON.stringify({ clicked: false });
  hits[0].dispatchEvent(new MouseEvent("click", { bubbles: true }));
  return JSON.stringify({ clicked: true });
})()
'@

$report = [ordered]@{ docId = $DocId; blockId = $BlockId; steps = [ordered]@{} }
Send-Raw '{"id":1799,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 1799)
Send-Raw ('{"id":1798,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '"}}')
[void](Receive-UntilId -MatchId 1798)
Start-Sleep -Milliseconds $WaitMs

$report.steps.before = Eval-Expr -Expr $domState
$report.steps.contentBefore = Read-BlockContent

$report.steps.previewClick = Eval-Expr -Expr $clickExpr
Start-Sleep -Milliseconds 800
$report.steps.contentAfterPreview = Read-BlockContent
$modalProbe = @'
(() => {
  const modal = document.querySelector("[data-typst-conversion-modal]");
  if (!modal) return JSON.stringify({ open: false });
  const rows = Array.from(modal.querySelectorAll("[data-id]"));
  const boxes = Array.from(modal.querySelectorAll('input[type="checkbox"]'));
  return JSON.stringify({
    open: true,
    rows: rows.length,
    checkboxes: boxes.length,
    checked: boxes.filter((b) => b.checked).length,
    buttons: Array.from(modal.querySelectorAll("button")).map((b) => (b.textContent || "").trim()),
    visible: modal.getBoundingClientRect().width > 0,
  });
})()
'@
$report.steps.modal = Eval-Expr -Expr $modalProbe

$confirmClick = @'
(() => {
  const modal = document.querySelector("[data-typst-conversion-modal]");
  if (!modal) return JSON.stringify({ clicked: false });
  const button = Array.from(modal.querySelectorAll("button")).find((b) => (b.textContent || "").indexOf("写入选中项") >= 0);
  if (!button) return JSON.stringify({ clicked: false, reason: "no-confirm-button" });
  button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  return JSON.stringify({ clicked: true });
})()
'@
$report.steps.writeClick = Eval-Expr -Expr $confirmClick
Start-Sleep -Milliseconds 1500
$report.steps.writeMessage = Eval-Expr -Expr 'JSON.stringify(Array.from(document.querySelectorAll(".b3-snackbar")).map((n) => (n.innerText || "").trim()).slice(-1))'
Start-Sleep -Milliseconds 1500
$report.steps.contentAfterWrite = Read-BlockContent
$report.steps.afterWrite = Eval-Expr -Expr $domState

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
