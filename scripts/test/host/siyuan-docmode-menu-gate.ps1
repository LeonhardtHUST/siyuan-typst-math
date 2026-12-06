# E2-01 文档三态菜单门禁（真机）
#
# 打开文档 → 点标题图标弹出菜单 → 点「数学渲染：本文件强制 KaTeX」→
# 校验：文档属性变成 custom-katexmath=1 且 custom-typstmath 被删除；页面上的 Typst 容器消失、宿主 KaTeX 接管。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [int]$Port = 6810,
  # 用枚举而不是自由文本：中文参数经 cmd 传递会被编码破坏。
  [ValidateSet("follow", "typst", "katex")][string]$Mode = "katex",
  # 置 1 时保留现有属性，用于验证“从 typst 切到 katex 会删掉对立属性”的互斥性。
  [switch]$KeepAttrs,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }

$conf = Get-Content (Join-Path $WorkRoot "ws2\conf\conf.json") -Raw | ConvertFrom-Json
$headers = @{ Authorization = "Token $($conf.api.token)"; "Content-Type" = "application/json" }
function Get-DocAttrs {
  $body = @{ id = $DocId } | ConvertTo-Json -Compress
  $response = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/attr/getBlockAttrs" -Method Post -Headers $headers -Body $body -TimeoutSec 30
  if ($response.code -ne 0) { throw "getBlockAttrs failed" }
  return $response.data
}
function Clear-DocMode {
  $body = @{ id = $DocId; attrs = @{ "custom-typstmath" = $null; "custom-katexmath" = $null } } | ConvertTo-Json -Compress
  Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/attr/setBlockAttrs" -Method Post -Headers $headers -Body $body -TimeoutSec 30 | Out-Null
}

$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 2800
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

$stateProbe = @"
(() => {
  const block = document.querySelector('[data-node-id="$BlockId"]');
  const container = block ? block.querySelector('[data-typst-preview]') : null;
  return JSON.stringify({
    content: block ? (block.getAttribute('data-content') || '') : null,
    claimed: block ? block.hasAttribute('data-render-typst') : null,
    layout: block ? block.getAttribute('data-typst-layout') : null,
    hasContainer: !!container,
    hasKatex: block ? !!block.querySelector('.katex') : null,
    height: block && block.firstElementChild ? Math.round(block.firstElementChild.getBoundingClientRect().height) : null,
  });
})()
"@

$openTitleMenu = @'
(() => {
  const candidates = [
    ".protyle-title__icon",
    ".protyle-title .protyle-title__icon",
    ".protyle-title__input",
    ".protyle-breadcrumb__item--current",
  ];
  for (const selector of candidates) {
    const element = document.querySelector(selector);
    if (!element) continue;
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    return JSON.stringify({ opened: true, selector });
  }
  return JSON.stringify({ opened: false });
})()
'@

$dumpItems = @'
(() => {
  const items = Array.from(document.querySelectorAll(".b3-menu__item, [class*='menu__item']"));
  const texts = items.map((el) => (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim());
  return JSON.stringify({ count: items.length, math: texts.filter((t) => t.indexOf("数学渲染") >= 0) });
})()
'@

$clickItem = @"
(() => {
  const norm = (el) => (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  const all = Array.from(document.querySelectorAll(".b3-menu__item, [class*='menu__item']"));
  // 只取“单个菜单项”：以『数学渲染』开头且长度较短（容器项会把三项拼在一起，长度很长）。
  const mathItems = all.filter((el) => {
    const text = norm(el);
    return text.indexOf("数学渲染") === 0 && text.length < 40;
  });
  const wanted = { follow: 0, typst: 1, katex: 2 }["$Mode"];
  const target = mathItems[wanted];
  if (!target) return JSON.stringify({ clicked: false, seen: all.map(norm).filter((t) => t.indexOf("数学渲染") >= 0) });
  const targetText = norm(target);
  target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  return JSON.stringify({ clicked: true, index: wanted, targetText, count: mathItems.length });
})()
"@

$report = [ordered]@{ docId = $DocId; blockId = $BlockId; mode = $Mode; target = $TargetLabel; steps = [ordered]@{} }
if (-not $KeepAttrs) {
  Clear-DocMode
  Start-Sleep -Milliseconds 600
}
$report.steps.attrsBefore = (Get-DocAttrs | ConvertTo-Json -Compress)

Send-Raw '{"id":2799,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 2799)
Send-Raw ('{"id":2798,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '"}}')
[void](Receive-UntilId -MatchId 2798)
Start-Sleep -Milliseconds 12000
$report.steps.domBefore = Eval-Expr -Expr $stateProbe
$report.steps.openMenu = Eval-Expr -Expr $openTitleMenu
Start-Sleep -Milliseconds 900
$report.steps.menuItems = Eval-Expr -Expr $dumpItems
$report.steps.click = Eval-Expr -Expr $clickItem
Start-Sleep -Milliseconds 3000
$report.steps.attrsAfter = (Get-DocAttrs | ConvertTo-Json -Compress)
$report.steps.domAfter = Eval-Expr -Expr $stateProbe

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
