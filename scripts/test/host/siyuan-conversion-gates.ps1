# 转换 UI 的两个关键门禁（真机）
#
# 阶段一（不可逆需显式勾选）：块内容含 \left/\right → 打开模态时复选框应**未勾选**；
#   勾上后确认 → 写入生效、插件重渲染。
# 阶段二（打开模态后源被改）：打开模态 → 用内核 API 改源 → 确认 → 必须拒绝覆盖，
#   内容保持被外部改后的值，提示含"源已变化"。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  [int]$Port = 6810,
  [int]$WaitMs = 12000,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }

$conf = Get-Content "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124\ws2\conf\conf.json" -Raw | ConvertFrom-Json
$headers = @{ Authorization = "Token $($conf.api.token)"; "Content-Type" = "application/json" }
function Set-BlockContent {
  param([string]$Content)
  $markdown = '$$' + "`n" + $Content + "`n" + '$$'
  $body = @{ id = $BlockId; dataType = "markdown"; data = $markdown } | ConvertTo-Json -Compress
  $response = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/block/updateBlock" -Method Post -Headers $headers -Body $body -TimeoutSec 30
  if ($response.code -ne 0) { throw "updateBlock failed: $($response.msg)" }
}
function Read-BlockContent {
  $body = @{ id = $BlockId } | ConvertTo-Json -Compress
  $response = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/block/getBlockKramdown" -Method Post -Headers $headers -Body $body -TimeoutSec 30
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
$script:id = 2000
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

$openModal = @'
(() => {
  const hits = Array.from(document.querySelectorAll("[title], [aria-label]")).filter((el) => ((el.getAttribute("title") || "") + (el.getAttribute("aria-label") || "")).indexOf("转换公式预览") >= 0);
  if (hits.length === 0) return JSON.stringify({ opened: false });
  hits[0].dispatchEvent(new MouseEvent("click", { bubbles: true }));
  return JSON.stringify({ opened: true });
})()
'@
$modalState = @'
(() => {
  const modal = document.querySelector("[data-typst-conversion-modal]");
  if (!modal) return JSON.stringify({ open: false });
  const box = modal.querySelector('input[type="checkbox"]');
  return JSON.stringify({
    open: true,
    rows: modal.querySelectorAll("[data-id]").length,
    hasCheckbox: !!box,
    checked: box ? box.checked : null,
  });
})()
'@
$checkBox = @'
(() => {
  const modal = document.querySelector("[data-typst-conversion-modal]");
  const box = modal ? modal.querySelector('input[type="checkbox"]') : null;
  if (!box) return JSON.stringify({ checked: false, reason: "no-checkbox" });
  box.checked = true;
  box.dispatchEvent(new Event("change", { bubbles: true }));
  return JSON.stringify({ checked: box.checked });
})()
'@
$clickConfirm = @'
(() => {
  const modal = document.querySelector("[data-typst-conversion-modal]");
  if (!modal) return JSON.stringify({ clicked: false });
  const button = Array.from(modal.querySelectorAll("button")).find((b) => (b.textContent || "").indexOf("写入选中项") >= 0);
  if (!button) return JSON.stringify({ clicked: false });
  button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  return JSON.stringify({ clicked: true });
})()
'@
$readMessage = 'JSON.stringify(Array.from(document.querySelectorAll(".b3-snackbar")).map((n) => (n.innerText || "").trim()).filter((t) => t.length > 0).slice(-1))'
$readDom = @"
(() => {
  const block = document.querySelector('[data-node-id="$BlockId"]');
  const container = block ? block.querySelector('[data-typst-preview]') : null;
  return JSON.stringify({
    content: block ? (block.getAttribute('data-content') || '') : null,
    layout: block ? block.getAttribute('data-typst-layout') : null,
    containerSvg: !!(container && container.shadowRoot && container.shadowRoot.querySelector('svg')),
  });
})()
"@

$report = [ordered]@{ docId = $DocId; blockId = $BlockId; phases = [ordered]@{} }
Send-Raw '{"id":1999,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 1999)
Send-Raw ('{"id":1998,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '"}}')
[void](Receive-UntilId -MatchId 1998)
Start-Sleep -Milliseconds $WaitMs

# 阶段一：不可逆项显式勾选
Set-BlockContent -Content '\left( x + 1 \right)'
Start-Sleep -Milliseconds 2500
$report.phases.lossy = [ordered]@{}
$report.phases.lossy.open = Eval-Expr -Expr $openModal
Start-Sleep -Milliseconds 600
$report.phases.lossy.modalBefore = Eval-Expr -Expr $modalState
$report.phases.lossy.check = Eval-Expr -Expr $checkBox
$report.phases.lossy.confirm = Eval-Expr -Expr $clickConfirm
Start-Sleep -Milliseconds 1200
$report.phases.lossy.message = Eval-Expr -Expr $readMessage
Start-Sleep -Milliseconds 1200
$report.phases.lossy.content = Read-BlockContent
$report.phases.lossy.dom = Eval-Expr -Expr $readDom

# 阶段二：打开模态后源被改 → 拒绝覆盖
# 先等阶段一的提示条消失（snackbar 会停留约 8 秒，否则会读到旧文案）。
Start-Sleep -Milliseconds 9000
$report.phases.stale = [ordered]@{}
$report.phases.stale.snackbarBeforePhase = Eval-Expr -Expr $readMessage
Set-BlockContent -Content '\left( y + 2 \right)'
Start-Sleep -Milliseconds 2500
$report.phases.stale.open = Eval-Expr -Expr $openModal
Start-Sleep -Milliseconds 600
$report.phases.stale.modalBefore = Eval-Expr -Expr $modalState
$report.phases.stale.check = Eval-Expr -Expr $checkBox
Set-BlockContent -Content '\left( y + 3 \right)'
Start-Sleep -Milliseconds 600
$report.phases.stale.contentBeforeConfirm = Read-BlockContent
$report.phases.stale.confirm = Eval-Expr -Expr $clickConfirm
Start-Sleep -Milliseconds 1500
$report.phases.stale.message = Eval-Expr -Expr $readMessage
$report.phases.stale.content = Read-BlockContent

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
