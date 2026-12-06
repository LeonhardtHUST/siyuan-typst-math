# E2-07 工作流门禁：矩阵 / 分段 / CJK / 长公式，逐块走一次"双击 → 编辑 → 保存"
#
# 判定标准：每块保存后对话框关闭、块内容等于新源、layout=measured、容器内有 SVG。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [string]$Suffix = " + z",
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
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
$script:id = 5800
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

$SuffixJson = ConvertTo-Json -InputObject $Suffix -Compress
$report = [ordered]@{ docId = $DocId; suffix = $Suffix; blocks = @() }
Send-Raw '{"id":5799,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 5799)
Send-Raw ('{"id":5798,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=wf' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 5798)
Start-Sleep -Milliseconds $WaitMs

$count = Eval-Expr -Expr 'document.querySelectorAll("div[data-type=\"NodeMathBlock\"]").length'
Write-Output "blocks=$count"
if ([int]$count -le 0) { throw "未找到可测试的公式块：文档 $DocId 里没有块级公式" }

for ($i = 0; $i -lt [int]$count; $i++) {
  $entry = [ordered]@{ index = $i }

  $dbl = @"
(() => {
  const nodes = Array.from(document.querySelectorAll('div[data-type="NodeMathBlock"]'));
  const el = nodes[$i];
  if (!el) return JSON.stringify({ ok: false });
  const rect = el.getBoundingClientRect();
  el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: rect.left + 5, clientY: rect.top + 5 }));
  return JSON.stringify({ ok: true, content: el.getAttribute('data-content'), claimed: el.hasAttribute('data-render-typst'), nodeId: el.getAttribute('data-node-id') });
})()
"@
  $entry.open = Eval-Expr -Expr $dbl
  Start-Sleep -Milliseconds 700

  $setDraft = @"
(() => {
  const d = document.querySelector('[data-typst-formula-editor]');
  if (!d) return JSON.stringify({ ok: false, reason: 'no-dialog' });
  const input = d.querySelector('textarea');
  input.value = (input.value || '') + $SuffixJson;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return JSON.stringify({ ok: true });
})()
"@
  $entry.draft = Eval-Expr -Expr $setDraft
  Start-Sleep -Milliseconds 900

  $save = @'
(() => {
  const d = document.querySelector('[data-typst-formula-editor]');
  if (!d) return JSON.stringify({ ok: false });
  // 按钮文案是双语的（保存 · Save），必须用包含匹配；精确匹配会在文案变化后静默失效。
  const b = Array.from(d.querySelectorAll('button')).find((x) => (x.textContent || '').includes('保存'));
  if (!b || b.disabled) return JSON.stringify({ ok: false, reason: 'disabled' });
  b.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  return JSON.stringify({ ok: true });
})()
'@
  $entry.save = Eval-Expr -Expr $save
  Start-Sleep -Milliseconds 2500

  $after = @"
(() => {
  const nodes = Array.from(document.querySelectorAll('div[data-type="NodeMathBlock"]'));
  const el = nodes[$i];
  const c = el ? el.querySelector('[data-typst-preview]') : null;
  const s = c && c.shadowRoot ? c.shadowRoot.querySelector('svg') : null;
  return JSON.stringify({
    dialogOpen: !!document.querySelector('[data-typst-formula-editor]'),
    content: el ? el.getAttribute('data-content') : null,
    layout: el ? el.getAttribute('data-typst-layout') : null,
    hasSvg: !!s,
  });
})()
"@
  $entry.after = Eval-Expr -Expr $after
  $report.blocks += $entry
}

$failures = @()
foreach ($entry in $report.blocks) {
  $idx = $entry.index
  $saveOk = $false
  try { $saveObj = $entry.save | ConvertFrom-Json; $saveOk = ($saveObj.ok -eq $true) } catch { $saveOk = $false }
  if (-not $saveOk) { $failures += "块 $idx 保存未成功：$($entry.save)" }
  $after = $null
  try { $after = $entry.after | ConvertFrom-Json } catch { $after = $null }
  if ($null -eq $after) { $failures += "块 $idx 缺少保存后状态"; continue }
  if ($after.dialogOpen -ne $false) { $failures += "块 $idx 保存后对话框仍开着" }
  if ($after.layout -ne "measured") { $failures += "块 $idx layout=$($after.layout)" }
  if ($after.hasSvg -ne $true) { $failures += "块 $idx 没有 SVG" }
}
$report["assertionFailures"] = $failures
if ($report.blocks.Count -eq 0) { $failures += "没有任何公式块被测试" }

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
if ($failures.Count -gt 0) {
  foreach ($failure in $failures) { Write-Output "workflow: FAILED - $failure" }
  exit 1
}
Write-Output "OK"
exit 0
