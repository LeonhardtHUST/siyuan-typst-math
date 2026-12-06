# E2-02 两个补充场景：行内公式编辑 / UI 路径上的并发拒绝
#
# -Scenario inline：行内公式双击 → 修改 → 保存 → 校验内容
# -Scenario stale ：打开对话框后由内核 API 改源 → 点保存 → 必须拒绝覆盖并保留草稿
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [ValidateSet("inline", "stale")][string]$Scenario = "inline",
  [string]$BlockId = "",
  [string]$NewSource = '\t{ a + d }',
  [string]$ExternalSource = '\t{ z + 9 }',
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [int]$Port = 6810,
  [int]$WaitMs = 12000,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }
$conf = Get-Content (Join-Path $WorkRoot "ws2\conf\conf.json") -Raw | ConvertFrom-Json
$headers = @{ Authorization = "Token $($conf.api.token)"; "Content-Type" = "application/json" }
function Set-BlockContent {
  param([string]$Id, [string]$Content)
  $body = @{ id = $Id; dataType = "markdown"; data = ('$$' + "`n" + $Content + "`n" + '$$') } | ConvertTo-Json -Compress
  Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/block/updateBlock" -Method Post -Headers $headers -Body $body -TimeoutSec 30 | Out-Null
}
function Read-BlockContent {
  param([string]$Id)
  $body = @{ id = $Id } | ConvertTo-Json -Compress
  $response = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/block/getBlockKramdown" -Method Post -Headers $headers -Body $body -TimeoutSec 30
  $matched = [regex]::Match([string]$response.data.kramdown, "(?s)^\s*\$\$\r?\n(.*?)\r?\n\$\$")
  if (-not $matched.Success) { return "<not-math>" }
  return $matched.Groups[1].Value
}

$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 4800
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
$report = [ordered]@{ docId = $DocId; scenario = $Scenario; steps = [ordered]@{} }
Send-Raw '{"id":4799,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 4799)
Send-Raw ('{"id":4798,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=' + $Scenario + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 4798)
Start-Sleep -Milliseconds $WaitMs

$selector = if ($Scenario -eq "inline") { 'span[data-type="inline-math"]' } else { '[data-node-id="' + $BlockId + '"]' }

$dblclick = @"
(() => {
  const target = document.querySelector('$selector');
  if (!target) return JSON.stringify({ ok: false, reason: 'not-found', selector: '$selector' });
  const rect = target.getBoundingClientRect();
  target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: rect.left + 5, clientY: rect.top + 5 }));
  return JSON.stringify({ ok: true, content: target.getAttribute('data-content'), claimed: target.hasAttribute('data-render-typst') });
})()
"@
$report.steps.dblclick = Eval-Expr -Expr $dblclick
Start-Sleep -Milliseconds 900

$dialogProbe = @'
(() => {
  const dialog = document.querySelector("[data-typst-formula-editor]");
  if (!dialog) return JSON.stringify({ open: false });
  const title = dialog.querySelector(".typst-formula-editor__title");
  const input = dialog.querySelector("textarea");
  const status = dialog.querySelector(".typst-formula-editor__status");
  return JSON.stringify({ open: true, title: title ? title.textContent : null, value: input ? input.value : null, status: status ? status.textContent : null });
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
  return JSON.stringify({ ok: true, value: input.value });
})()
"@
$report.steps.setDraft = Eval-Expr -Expr $setDraft
Start-Sleep -Milliseconds 1000

if ($Scenario -eq "stale") {
  # 外部改动：直接在对话框开着的时候改内核内容
  Set-BlockContent -Id $BlockId -Content $ExternalSource
  Start-Sleep -Milliseconds 800
  $report.steps.externalContent = Read-BlockContent -Id $BlockId
}

$clickSave = @'
(() => {
  const dialog = document.querySelector("[data-typst-formula-editor]");
  if (!dialog) return JSON.stringify({ ok: false });
  const save = Array.from(dialog.querySelectorAll("button")).find((b) => (b.textContent || "").includes("保存"));
  if (!save) return JSON.stringify({ ok: false, reason: "no-save-button" });
  if (save.disabled) return JSON.stringify({ ok: false, reason: "save-disabled" });
  save.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  return JSON.stringify({ ok: true });
})()
'@
$report.steps.clickSave = Eval-Expr -Expr $clickSave
Start-Sleep -Milliseconds 3000

$report.steps.dialogAfterSave = Eval-Expr -Expr $dialogProbe
$report.steps.domAfter = Eval-Expr -Expr ('(() => { const t = document.querySelector(' + "'" + $selector.Replace("'", "\'") + "'" + '); return JSON.stringify({ content: t ? t.getAttribute("data-content") : null, claimed: t ? t.hasAttribute("data-render-typst") : null, layout: t ? t.getAttribute("data-typst-layout") : null }); })()')
if ($Scenario -eq "stale") {
  $report.steps.contentAfter = Read-BlockContent -Id $BlockId
}

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
