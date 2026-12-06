# E2-02 双击入口 + 保存真机门禁
#
# 走自建入口（不依赖宿主菜单）：双击**已被插件渲染**的公式 → 对话框 → 改源 → 保存。
# 双击用合成 MouseEvent（监听器是我们自己的，合成事件有效；宿主菜单那条路已证明不可脚本化）。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  # 默认源带唯一后缀：门禁必须幂等，否则第二次跑时源没变、保存按钮 disabled（本轮踩到）。
  [string]$NewSource = "",
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [int]$Port = 6810,
  [int]$WaitMs = 12000,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }
$conf = Get-Content (Join-Path $WorkRoot "ws2\conf\conf.json") -Raw | ConvertFrom-Json
$headers = @{ Authorization = "Token $($conf.api.token)"; "Content-Type" = "application/json" }
function Read-BlockContent {
  $body = @{ id = $BlockId } | ConvertTo-Json -Compress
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
$script:id = 4600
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

# 用 JSON 编码注入源：直接拼进 JS 字面量时 `\t` 会被当成制表符（本轮踩过）。
if ($NewSource -eq "") {
  $NewSource = "\t{ a + $([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() % 1000) }"
}
$NewSourceJson = ConvertTo-Json -InputObject $NewSource -Compress
$report = [ordered]@{ docId = $DocId; blockId = $BlockId; newSource = $NewSource; steps = [ordered]@{} }
Send-Raw '{"id":4599,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 4599)
Send-Raw ('{"id":4598,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=dbl' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 4598)
Start-Sleep -Milliseconds $WaitMs

$report.steps.contentBefore = Read-BlockContent
$report.steps.stateBefore = Eval-Expr -Expr ('(() => { const b = document.querySelector("[data-node-id=\"' + $BlockId + '\"]"); return JSON.stringify({ claimed: b ? b.hasAttribute("data-render-typst") : null, content: b ? b.getAttribute("data-content") : null }); })()')

$dblclick = @"
(() => {
  const block = document.querySelector('[data-node-id="$BlockId"]');
  if (!block) return JSON.stringify({ ok: false, reason: 'no-block' });
  const rect = block.getBoundingClientRect();
  const opts = { bubbles: true, cancelable: true, clientX: rect.left + 10, clientY: rect.top + 10 };
  block.dispatchEvent(new MouseEvent('dblclick', opts));
  return JSON.stringify({ ok: true });
})()
"@
$report.steps.dblclick = Eval-Expr -Expr $dblclick
Start-Sleep -Milliseconds 900

$dialogProbe = @'
(() => {
  const dialog = document.querySelector("[data-typst-formula-editor]");
  if (!dialog) return JSON.stringify({ open: false });
  const input = dialog.querySelector("textarea");
  const status = dialog.querySelector(".typst-formula-editor__status");
  const buttons = Array.from(dialog.querySelectorAll("button")).map((b) => ({ text: (b.textContent || "").trim(), disabled: b.disabled }));
  return JSON.stringify({ open: true, value: input ? input.value : null, status: status ? status.textContent : null, buttons });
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
Start-Sleep -Milliseconds 1200
$report.steps.dialogAfterEdit = Eval-Expr -Expr $dialogProbe

$clickSave = @'
(() => {
  const dialog = document.querySelector("[data-typst-formula-editor]");
  if (!dialog) return JSON.stringify({ ok: false, reason: "no-dialog" });
  const save = Array.from(dialog.querySelectorAll("button")).find((b) => (b.textContent || "").includes("保存"));
  if (!save) return JSON.stringify({ ok: false, reason: "no-save-button" });
  if (save.disabled) return JSON.stringify({ ok: false, reason: "save-disabled" });
  save.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  return JSON.stringify({ ok: true });
})()
'@
$report.steps.clickSave = Eval-Expr -Expr $clickSave
Start-Sleep -Milliseconds 3500

$report.steps.dialogAfterSave = Eval-Expr -Expr $dialogProbe
$report.steps.contentAfter = Read-BlockContent
$report.steps.domAfter = Eval-Expr -Expr ('(() => { const b = document.querySelector("[data-node-id=\"' + $BlockId + '\"]"); const c = b ? b.querySelector("[data-typst-preview]") : null; const s = c && c.shadowRoot ? c.shadowRoot.querySelector("svg") : null; return JSON.stringify({ content: b ? b.getAttribute("data-content") : null, claimed: b ? b.hasAttribute("data-render-typst") : null, layout: b ? b.getAttribute("data-typst-layout") : null, hasSvg: !!s }); })()')

$failures = @()
$saveResult = $null
try { $saveResult = $report.steps.clickSave | ConvertFrom-Json } catch { }
if ($null -eq $saveResult -or $saveResult.ok -ne $true) { $failures += "保存点击失败：$($report.steps.clickSave)" }
if ($report.steps.contentAfter -ne $report.newSource) { $failures += "保存后内容不是新源：$($report.steps.contentAfter)" }
$dialogAfterSave = $null
try { $dialogAfterSave = $report.steps.dialogAfterSave | ConvertFrom-Json } catch { }
if ($null -eq $dialogAfterSave -or $dialogAfterSave.open -ne $false) { $failures += "保存后对话框未关闭" }
$report["assertionFailures"] = $failures

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
if ($failures.Count -gt 0) {
  foreach ($failure in $failures) { Write-Output "dblclick: FAILED - $failure" }
  exit 1
}
Write-Output "OK"
exit 0
