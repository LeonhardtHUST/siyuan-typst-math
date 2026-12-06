# E3-02 转换写入门禁（绑定当前产物）：顶栏入口 → 双栏模态 → 确认写入 → 校验内容与渲染
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  # 门禁自建夹具：先把块设成**LaTeX 源**再转换。
  # 否则文档里可能已是 Typst 文本（如 `frac(1, 2)`），再当 LaTeX 转会被按字母并置拆成 `f r a c(1, 2)`。
  [string]$SetupLatex = "",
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
  $m = [regex]::Match([string]$response.data.kramdown, "(?s)^\s*\$\$\r?\n(.*?)\r?\n\$\$")
  if (-not $m.Success) { return "<not-math>" }
  return $m.Groups[1].Value
}
$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 5600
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
if ($SetupLatex -ne "") {
  $body = @{ id = $BlockId; dataType = "markdown"; data = ('$$' + "`n" + $SetupLatex + "`n" + '$$') } | ConvertTo-Json -Compress
  Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/block/updateBlock" -Method Post -Headers $headers -Body $body -TimeoutSec 30 | Out-Null
  Start-Sleep -Milliseconds 800
}
$report = [ordered]@{ docId = $DocId; blockId = $BlockId; steps = [ordered]@{} }
Send-Raw '{"id":5599,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 5599)
Send-Raw ('{"id":5598,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=w' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 5598)
Start-Sleep -Milliseconds $WaitMs
$report.steps.contentBefore = Read-BlockContent
# 守卫：DOM 里的内容必须与会话读到的一致，否则说明页面是陈旧/别的文档，转换会在错误输入上进行。
$report.steps.domContent = Eval-Expr -Expr ('(() => { const el = document.querySelector("[data-node-id=\"' + $BlockId + '\"]"); return JSON.stringify({ content: el ? el.getAttribute("data-content") : null, href: location.href.slice(-24) }); })()')
if ($SetupLatex -ne "") {
  $dom = $report.steps.domContent | ConvertFrom-Json
  if ($dom.content -ne $SetupLatex) {
    throw "夹具不一致：DOM 内容为 $($dom.content)，期望 $SetupLatex（页面陈旧或打开了别的文档）"
  }
}
$open = @'
(() => {
  const hits = Array.from(document.querySelectorAll("[title], [aria-label]")).filter((el) => ((el.getAttribute("title") || "") + (el.getAttribute("aria-label") || "")).indexOf("转换公式预览") >= 0);
  if (hits.length === 0) return JSON.stringify({ opened: false });
  hits[0].dispatchEvent(new MouseEvent("click", { bubbles: true }));
  return JSON.stringify({ opened: true });
})()
'@
$report.steps.open = Eval-Expr -Expr $open
Start-Sleep -Milliseconds 900
$report.steps.modal = Eval-Expr -Expr '(() => { const m = document.querySelector("[data-typst-conversion-modal]"); if (!m) return JSON.stringify({ open: false }); const rows = m.querySelectorAll("[data-id]"); const boxes = m.querySelectorAll(''input[type="checkbox"]''); return JSON.stringify({ open: true, rows: rows.length, checkboxes: boxes.length, checked: Array.from(boxes).filter((b) => b.checked).length }); })()'
$confirm = @'
(() => {
  const m = document.querySelector("[data-typst-conversion-modal]");
  if (!m) return JSON.stringify({ clicked: false });
  const b = Array.from(m.querySelectorAll("button")).find((x) => (x.textContent || "").indexOf("写入选中项") >= 0);
  if (!b || b.disabled) return JSON.stringify({ clicked: false, reason: "unavailable" });
  b.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  return JSON.stringify({ clicked: true });
})()
'@
$report.steps.confirm = Eval-Expr -Expr $confirm
Start-Sleep -Milliseconds 3000
$report.steps.message = Eval-Expr -Expr 'JSON.stringify(Array.from(document.querySelectorAll(".b3-snackbar")).map((n) => (n.innerText || "").trim()).filter((t) => t.length > 0).slice(-1))'
$report.steps.contentAfter = Read-BlockContent
$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
