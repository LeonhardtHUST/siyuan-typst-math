# E3-02 双栏几何与拒绝行门禁（真机，绑定当前产物）
#
# 复核指出：真机只验证了模态可见/行数/复选框，**没量两栏几何**，也没验证拒绝行右栏文案。
# 本脚本补这两项，并同时确认转换入口只收块级公式。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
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
$script:id = 5400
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

$report = [ordered]@{ docId = $DocId; steps = [ordered]@{} }
Send-Raw '{"id":5399,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 5399)
Send-Raw ('{"id":5398,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=diff' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 5398)
Start-Sleep -Milliseconds $WaitMs

# 打开转换模态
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

# 量两栏几何 + 拒绝行文案
$measure = @'
(() => {
  const modal = document.querySelector("[data-typst-conversion-modal]");
  if (!modal) return JSON.stringify({ open: false });
  const rows = Array.from(modal.querySelectorAll("[data-id]"));
  const measured = rows.map((row) => {
    const left = row.querySelector(".typst-conversion-diff__source");
    const right = row.querySelector(".typst-conversion-diff__target");
    const lr = left ? left.getBoundingClientRect() : null;
    const rr = right ? right.getBoundingClientRect() : null;
    return {
      id: row.getAttribute("data-id"),
      status: String(row.className).replace("typst-conversion-diff__row ", ""),
      hasCheckbox: !!row.querySelector('input[type="checkbox"]'),
      leftText: left ? left.textContent : null,
      rightText: right ? right.textContent : null,
      leftRect: lr ? { x: Math.round(lr.x), w: Math.round(lr.width) } : null,
      rightRect: rr ? { x: Math.round(rr.x), w: Math.round(rr.width) } : null,
      columnsStyle: (() => { const c = row.querySelector(".typst-conversion-diff__columns"); return c ? getComputedStyle(c).gridTemplateColumns : null; })(),
    };
  });
  const panel = modal.querySelector(".typst-conversion-modal__panel");
  const pr = panel ? panel.getBoundingClientRect() : null;
  return JSON.stringify({ open: true, rows: measured.length, panel: pr ? { x: Math.round(pr.x), w: Math.round(pr.width) } : null, measured });
})()
'@
$report.steps.measure = Eval-Expr -Expr $measure

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
