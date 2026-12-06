# E2-02/E2-03 预览诊断门禁：输入错误草稿 → 预览区出现诊断 → 点击诊断把光标移到错误位置
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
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
$script:id = 7800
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
$report = [ordered]@{ docId = $DocId; blockId = $BlockId; steps = [ordered]@{} }
Send-Raw '{"id":7799,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 7799)
Send-Raw ('{"id":7798,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=diag' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 7798)
Start-Sleep -Milliseconds $WaitMs

$report.steps.open = Eval-Expr -Expr ('(() => { const el = document.querySelector("[data-node-id=\"' + $BlockId + '\"]"); if (!el) return JSON.stringify({ ok: false }); el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })); return JSON.stringify({ ok: true }); })()')
Start-Sleep -Milliseconds 1200

# 输入一个必然编译失败的草稿（未定义变量）
$report.steps.typeInvalid = Eval-Expr -Expr '(() => { const d = document.querySelector("[data-typst-formula-editor]"); if (!d) return JSON.stringify({ ok: false }); const input = d.querySelector("textarea"); input.value = "\\t{ nope_undefined }"; input.selectionStart = input.value.length; input.dispatchEvent(new Event("input", { bubbles: true })); return JSON.stringify({ ok: true }); })()'
Start-Sleep -Milliseconds 4000

$report.steps.diagnostics = Eval-Expr -Expr '(() => { const d = document.querySelector("[data-typst-formula-editor]"); if (!d) return JSON.stringify({ open: false }); const p = d.querySelector("[data-preview]"); const rows = Array.from(p ? p.querySelectorAll(".typst-formula-editor__diagnostic") : []); return JSON.stringify({ state: p ? p.getAttribute("data-preview-state") : null, count: rows.length, texts: rows.map((r) => (r.textContent || "").slice(0, 80)) }); })()'

$report.steps.clickJump = Eval-Expr -Expr '(() => { const d = document.querySelector("[data-typst-formula-editor]"); if (!d) return JSON.stringify({ ok: false }); const p = d.querySelector("[data-preview]"); const row = p ? p.querySelector(".typst-formula-editor__diagnostic") : null; if (!row) return JSON.stringify({ ok: false, reason: "no-diagnostic" }); row.dispatchEvent(new MouseEvent("click", { bubbles: true })); const input = d.querySelector("textarea"); return JSON.stringify({ ok: true, start: input.selectionStart, end: input.selectionEnd, selected: input.value.slice(input.selectionStart, input.selectionEnd) }); })()'

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
