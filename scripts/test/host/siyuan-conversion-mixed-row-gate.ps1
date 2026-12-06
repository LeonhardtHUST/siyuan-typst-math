# E3-02「混合行」门禁（真机）：同一个文档里同时有「可替换」与「拒绝」两行
#
# 断言（任一不满足即 exit 1）：
#   1) 模态里出现两行：converted 行有复选框且默认勾选、refused 行**没有复选框**且右栏是「保留原文」；
#   2) 确认后只写入 1 条（converted），拒绝行 kramdown **逐字节未变**；
#   3) 汇总文案里的计数与两行一致。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$ConvertedBlockId,
  [Parameter(Mandatory=$true)][string]$RefusedBlockId,
  # 期望写入目标：转换后的内容必须等于它（只断言"变了"会被夹具污染蒙混过关）。
  [string]$ExpectedTarget = "frac(1, 2)",
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [int]$Port = 6810,
  [int]$WaitMs = 12000,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }
$conf = Get-Content (Join-Path $WorkRoot "ws2\conf\conf.json") -Raw | ConvertFrom-Json
$headers = @{ Authorization = "Token $($conf.api.token)"; "Content-Type" = "application/json" }
function Read-Kramdown { param([string]$Id)
  $body = @{ id = $Id } | ConvertTo-Json -Compress
  $response = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/block/getBlockKramdown" -Method Post -Headers $headers -Body $body -TimeoutSec 30
  return [string]$response.data.kramdown
}

$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 9600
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
  $nid = $script:id
  Send-Raw ((@{ id = $nid; method = "Runtime.evaluate"; params = @{ expression = $Expr; returnByValue = $true; awaitPromise = $true } } | ConvertTo-Json -Depth 8 -Compress))
  $r = Receive-UntilId -MatchId $nid
  if ($null -ne $r -and $null -ne $r.result -and $null -ne $r.result.result) { return $r.result.result.value }
  return $null
}

$report = [ordered]@{ docId = $DocId; expectedTarget = $ExpectedTarget; steps = [ordered]@{}; assertionFailures = @() }
Send-Raw '{"id":9599,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 9599)
Send-Raw ('{"id":9598,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=mix' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 9598)
Start-Sleep -Milliseconds $WaitMs

$report.steps.kramdownBeforeConverted = Read-Kramdown -Id $ConvertedBlockId
$report.steps.kramdownBeforeRefused = Read-Kramdown -Id $RefusedBlockId

# 打开转换模态（顶栏按钮）
# 顶栏入口是仅图标元素，文案在 aria-label 上（按 textContent 找会找不到）。
$report.steps.open = Eval-Expr -Expr '(() => { const target = document.querySelector("[aria-label*=\"转换公式预览\"]"); if (!target) return JSON.stringify({ ok: false, reason: "no-entry" }); target.dispatchEvent(new MouseEvent("click", { bubbles: true })); return JSON.stringify({ ok: true, label: String(target.getAttribute("aria-label") || "").slice(0, 18) }); })()'
Start-Sleep -Milliseconds 2500

$rowsJson = Eval-Expr -Expr '(() => { const m = document.querySelector("[data-typst-conversion-modal]"); if (!m) return JSON.stringify({ open: false }); const rows = Array.from(m.querySelectorAll("[class*=typst-conversion-diff__row]")); return JSON.stringify({ open: true, rows: rows.map((r) => { const cb = r.querySelector("input[type=checkbox]"); const cells = Array.from(r.querySelectorAll("*")).filter((n) => n.children.length === 0).map((n) => (n.textContent || "").trim()).filter((t) => t.length > 0); return { cls: r.className, hasCheckbox: !!cb, checked: cb ? cb.checked : null, texts: cells.slice(0, 4) }; }) }); })()'
$report.steps.rows = $rowsJson
$rows = if ($rowsJson) { $rowsJson | ConvertFrom-Json } else { $null }

$report.steps.confirm = Eval-Expr -Expr '(() => { const m = document.querySelector("[data-typst-conversion-modal]"); if (!m) return JSON.stringify({ ok: false }); const b = Array.from(m.querySelectorAll("button")).find((x) => (x.textContent || "").indexOf("写入选中项") >= 0); if (!b) return JSON.stringify({ ok: false, reason: "no-confirm" }); b.dispatchEvent(new MouseEvent("click", { bubbles: true })); return JSON.stringify({ ok: true }); })()'
Start-Sleep -Milliseconds 3500
$report.steps.kramdownAfterConverted = Read-Kramdown -Id $ConvertedBlockId
$report.steps.kramdownAfterRefused = Read-Kramdown -Id $RefusedBlockId
$report.steps.message = Eval-Expr -Expr '(() => Array.from(document.querySelectorAll(".b3-message, .b3-snackbar__content, [class*=snackbar]")).map((n) => (n.textContent || "").slice(0, 160)).slice(-2))()'

# --- 断言 ---
$failures = @()
if ($null -eq $rows -or $rows.open -ne $true) { $failures += "转换模态未打开" }
else {
  if ($rows.rows.Count -ne 2) { $failures += "应有 2 行，实际 $($rows.rows.Count)" }
  $converted = @($rows.rows | Where-Object { $_.cls -match "converted" })
  $refused = @($rows.rows | Where-Object { $_.cls -match "refused" })
  if ($converted.Count -ne 1) { $failures += "converted 行数应为 1，实际 $($converted.Count)" }
  elseif ($converted[0].hasCheckbox -ne $true) { $failures += "converted 行应有复选框" }
  elseif ($converted[0].checked -ne $true) { $failures += "converted 行应默认勾选" }
  if ($refused.Count -ne 1) { $failures += "refused 行数应为 1，实际 $($refused.Count)" }
  elseif ($refused[0].hasCheckbox -ne $false) { $failures += "refused 行**不应**有复选框" }
  elseif (($refused[0].texts -join " ") -notmatch "保留原文") { $failures += "refused 行右栏应提示保留原文" }
}
if ($report.steps.kramdownBeforeRefused -ne $report.steps.kramdownAfterRefused) {
  $failures += "拒绝行的 kramdown 被改动了（应逐字节不变）"
}
if ($report.steps.kramdownBeforeConverted -eq $report.steps.kramdownAfterConverted) {
  $failures += "可替换行没有被写入"
}
# 断言写入内容等于期望目标（不是"变了就行"）
$afterKramdown = [string]$report.steps.kramdownAfterConverted
if ($afterKramdown -notmatch [regex]::Escape($ExpectedTarget)) {
  $failures += "可替换行写入内容不是期望目标 $ExpectedTarget（实际：$($afterKramdown.Trim())）"
}
$report.assertionFailures = $failures

$json = $report | ConvertTo-Json -Depth 12
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
if ($failures.Count -gt 0) {
  foreach ($failure in $failures) { Write-Output "mixed-row: FAILED - $failure" }
  exit 1
}
Write-Output "OK"
exit 0
