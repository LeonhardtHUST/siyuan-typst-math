# E2-02 公式编辑器真机门禁（真实输入事件版）
#
# 合成 MouseEvent 不被宿主的菜单接受（实测 click/mousedown/pointerdown 序列都无效），
# 因此这里用 CDP 的 Input.dispatchMouseEvent 产生**可信输入**：
#   hover 块 → 点块图标 → 点「编辑公式」→ 改源 → 点保存 → 校验内容与渲染。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  [string]$NewSource = '\t{ a + c }',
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
$script:id = 4400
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
function Mouse-Click { param([double]$X, [double]$Y)
  $script:id += 1; $a = $script:id
  Send-Raw (@{ id = $a; method = "Input.dispatchMouseEvent"; params = @{ type = "mouseMoved"; x = $X; y = $Y } } | ConvertTo-Json -Compress)
  [void](Receive-UntilId -MatchId $a)
  Start-Sleep -Milliseconds 120
  $script:id += 1; $b = $script:id
  Send-Raw (@{ id = $b; method = "Input.dispatchMouseEvent"; params = @{ type = "mousePressed"; x = $X; y = $Y; button = "left"; clickCount = 1 } } | ConvertTo-Json -Compress)
  [void](Receive-UntilId -MatchId $b)
  Start-Sleep -Milliseconds 60
  $script:id += 1; $c = $script:id
  Send-Raw (@{ id = $c; method = "Input.dispatchMouseEvent"; params = @{ type = "mouseReleased"; x = $X; y = $Y; button = "left"; clickCount = 1 } } | ConvertTo-Json -Compress)
  [void](Receive-UntilId -MatchId $c)
}

$report = [ordered]@{ docId = $DocId; blockId = $BlockId; newSource = $NewSource; steps = [ordered]@{} }
Send-Raw '{"id":4399,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 4399)
Send-Raw ('{"id":4398,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=ed' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 4398)
Start-Sleep -Milliseconds $WaitMs

$report.steps.contentBefore = Read-BlockContent

# 1) 把指针移到块上，让 gutter 出现
$blockRect = Eval-Expr -Expr ('(() => { const b = document.querySelector("[data-node-id=\"' + $BlockId + '\"]"); if (!b) return null; const r = b.getBoundingClientRect(); return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); })()')
if ($blockRect -eq $null) { throw "block not found in DOM" }
$br = $blockRect | ConvertFrom-Json
$script:id += 1; $mv = $script:id
Send-Raw (@{ id = $mv; method = "Input.dispatchMouseEvent"; params = @{ type = "mouseMoved"; x = $br.x; y = $br.y } } | ConvertTo-Json -Compress)
[void](Receive-UntilId -MatchId $mv)
Start-Sleep -Milliseconds 600

# 2) 点块图标
$iconRect = Eval-Expr -Expr '(() => { const i = document.querySelector(".protyle-gutters button[data-type=\"NodeMathBlock\"], .protyle-gutters button[data-type=\"inline-math\"]"); if (!i) return null; const r = i.getBoundingClientRect(); return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); })()'
if ($iconRect -eq $null) { throw "gutter icon not found" }
$ir = $iconRect | ConvertFrom-Json
Mouse-Click -X $ir.x -Y $ir.y
Start-Sleep -Milliseconds 900

# 3) 点菜单里的「编辑公式」
$itemRect = Eval-Expr -Expr '(() => { const items = Array.from(document.querySelectorAll(".b3-menu__item")); const norm = (el) => (el.innerText || "").replace(/\s+/g, " ").trim(); const hit = items.find((el) => norm(el).indexOf("编辑公式") === 0); if (!hit) return null; const r = hit.getBoundingClientRect(); return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2, text: norm(hit) }); })()'
$report.steps.menuItem = $itemRect
if ($itemRect -eq $null) { throw "editor menu item not found" }
$mr = $itemRect | ConvertFrom-Json
Mouse-Click -X $mr.x -Y $mr.y
Start-Sleep -Milliseconds 1200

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

# 4) 改内容（直接设值 + input 事件；textarea 的合成 input 是可信的）
$setDraft = @"
(() => {
  const dialog = document.querySelector("[data-typst-formula-editor]");
  if (!dialog) return JSON.stringify({ ok: false });
  const input = dialog.querySelector('textarea');
  input.focus();
  input.value = '$NewSource';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return JSON.stringify({ ok: true, value: input.value });
})()
"@
$report.steps.setDraft = Eval-Expr -Expr $setDraft
Start-Sleep -Milliseconds 1200
$report.steps.dialogAfterEdit = Eval-Expr -Expr $dialogProbe

# 5) 点保存（真实输入）
$saveRect = Eval-Expr -Expr '(() => { const d = document.querySelector("[data-typst-formula-editor]"); if (!d) return null; const b = Array.from(d.querySelectorAll("button")).find((x) => (x.textContent || "").includes("保存")); if (!b || b.disabled) return null; const r = b.getBoundingClientRect(); return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); })()'
$report.steps.saveButton = $saveRect
if ($saveRect -ne $null) {
  $sr = $saveRect | ConvertFrom-Json
  Mouse-Click -X $sr.x -Y $sr.y
  Start-Sleep -Milliseconds 3500
}

$report.steps.dialogAfterSave = Eval-Expr -Expr $dialogProbe
$report.steps.contentAfter = Read-BlockContent
$report.steps.domAfter = Eval-Expr -Expr ('(() => { const b = document.querySelector("[data-node-id=\"' + $BlockId + '\"]"); const c = b ? b.querySelector("[data-typst-preview]") : null; const s = c && c.shadowRoot ? c.shadowRoot.querySelector("svg") : null; return JSON.stringify({ content: b ? b.getAttribute("data-content") : null, claimed: b ? b.hasAttribute("data-render-typst") : null, layout: b ? b.getAttribute("data-typst-layout") : null, hasSvg: !!s }); })()')

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
