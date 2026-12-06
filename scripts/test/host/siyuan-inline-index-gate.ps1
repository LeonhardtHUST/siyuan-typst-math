# E2-02 行内索引稳定性门禁（真机）
#
# -Scenario multi ：三条行内公式，编辑**第 2 条**，断言只有它变、其余与正文不动
# -Scenario shift ：打开第 2 条的对话框后，由内核 API 在**开头插入**一条公式使索引整体后移，
#                   再保存 → 必须拒绝（stale/failed），绝不能错写到第 3 条或覆盖别人的内容
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  [ValidateSet("multi", "shift")][string]$Scenario = "multi",
  [string]$NewSource = '\t{ b2 }',
  # 走文件而不是命令行参数：中文经 cmd 传递会被破坏成 `?`（本项目已多次踩到）。
  [string]$ShiftedFile = "",
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [int]$Port = 6810,
  [int]$WaitMs = 12000,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }
$conf = Get-Content (Join-Path $WorkRoot "ws2\conf\conf.json") -Raw | ConvertFrom-Json
# 必须带 charset 且按 UTF-8 字节发送：Invoke-RestMethod 对字符串 body 默认不是 UTF-8，
# 会把中文写成 `?`（本轮踩到，且污染了测试文档的正文）。
$headers = @{ Authorization = "Token $($conf.api.token)"; "Content-Type" = "application/json; charset=utf-8" }
function Set-Paragraph { param([string]$Markdown)
  $json = @{ id = $BlockId; dataType = "markdown"; data = $Markdown } | ConvertTo-Json -Compress
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/block/updateBlock" -Method Post -Headers $headers -Body $bytes -TimeoutSec 30 | Out-Null
}
function Read-Paragraph {
  $body = @{ id = $BlockId } | ConvertTo-Json -Compress
  $response = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/block/getBlockKramdown" -Method Post -Headers $headers -Body $body -TimeoutSec 30
  return [string]$response.data.kramdown
}

$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 5000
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

$NewSourceJson = ConvertTo-Json -InputObject $NewSource -Compress
$report = [ordered]@{ docId = $DocId; blockId = $BlockId; scenario = $Scenario; steps = [ordered]@{} }
Send-Raw '{"id":4999,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 4999)
Send-Raw ('{"id":4998,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=m' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 4998)
Start-Sleep -Milliseconds $WaitMs

$report.steps.paragraphBefore = Read-Paragraph
$report.steps.inlines = Eval-Expr -Expr 'JSON.stringify(Array.from(document.querySelectorAll("span[data-type=\"inline-math\"]")).map((el, i) => ({ i, content: el.getAttribute("data-content"), claimed: el.hasAttribute("data-render-typst") })))'

# 双击第 2 条（索引 1）
$dblclickSecond = @'
(() => {
  const nodes = Array.from(document.querySelectorAll('span[data-type="inline-math"]'));
  const target = nodes[1];
  if (!target) return JSON.stringify({ ok: false, count: nodes.length });
  const rect = target.getBoundingClientRect();
  target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: rect.left + 3, clientY: rect.top + 3 }));
  return JSON.stringify({ ok: true, content: target.getAttribute('data-content') });
})()
'@
$report.steps.dblclick = Eval-Expr -Expr $dblclickSecond
Start-Sleep -Milliseconds 900

$dialogProbe = @'
(() => {
  const dialog = document.querySelector("[data-typst-formula-editor]");
  if (!dialog) return JSON.stringify({ open: false });
  const input = dialog.querySelector("textarea");
  const status = dialog.querySelector(".typst-formula-editor__status");
  return JSON.stringify({ open: true, value: input ? input.value : null, status: status ? status.textContent : null });
})()
'@
$report.steps.dialog = Eval-Expr -Expr $dialogProbe

$setDraft = @"
(() => {
  const dialog = document.querySelector("[data-typst-formula-editor]");
  if (!dialog) return JSON.stringify({ ok: false });
  const input = dialog.querySelector('textarea');
  input.value = $NewSourceJson;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return JSON.stringify({ ok: true });
})()
"@
$report.steps.setDraft = Eval-Expr -Expr $setDraft
Start-Sleep -Milliseconds 900

if ($Scenario -eq "shift") {
  if ($ShiftedFile -eq "") { throw "shift 场景需要 -ShiftedFile" }
  # 必须显式按 UTF-8 读：Get-Content -Raw 在中文环境下会按 ANSI 解码，把中文变成 `?`。
  $shifted = ([System.IO.File]::ReadAllText($ShiftedFile, [System.Text.Encoding]::UTF8) | ConvertFrom-Json).markdown
  Set-Paragraph -Markdown $shifted
  Start-Sleep -Milliseconds 900
  $report.steps.paragraphAfterShift = Read-Paragraph
}

$clickSave = @'
(() => {
  const dialog = document.querySelector("[data-typst-formula-editor]");
  if (!dialog) return JSON.stringify({ ok: false });
  const save = Array.from(dialog.querySelectorAll("button")).find((b) => (b.textContent || "").includes("保存"));
  if (!save) return JSON.stringify({ ok: false, reason: "no-save" });
  if (save.disabled) return JSON.stringify({ ok: false, reason: "disabled" });
  save.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  return JSON.stringify({ ok: true });
})()
'@
$report.steps.clickSave = Eval-Expr -Expr $clickSave
Start-Sleep -Milliseconds 3000

$report.steps.dialogAfterSave = Eval-Expr -Expr $dialogProbe
$report.steps.paragraphAfter = Read-Paragraph

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
