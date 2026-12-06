# E2-07『多视图并发不丢数据』门禁：
#   同一个文档在两个标签里分别打开编辑器，A 先保存，B 再保存 → B 必须被 stale 拒绝，
#   内核内容保留 A 的写入，B 的草稿不丢（对话框仍开着并显示原因）。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  # 草稿默认带唯一后缀：否则 A 的草稿可能与当前内容相同（save 变成 unchanged），
  # 并发分支就构造不出来（本轮踩到）。
  [string]$DraftA = "",
  [string]$DraftB = "",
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

class CdpSession {
  [System.Net.WebSockets.ClientWebSocket]$Socket
  [int]$NextId
  [byte[]]$Buffer
  CdpSession([string]$Url) {
    $this.Socket = New-Object System.Net.WebSockets.ClientWebSocket
    $this.NextId = 9000
    $this.Buffer = New-Object byte[] 262144
    $ct = [System.Threading.CancellationToken]::None
    $this.Socket.ConnectAsync([Uri]$Url, $ct).GetAwaiter().GetResult() | Out-Null
  }
  [object]Eval([string]$Expr) {
    $this.NextId += 1
    $nid = $this.NextId
    $payload = @{ id = $nid; method = "Runtime.evaluate"; params = @{ expression = $Expr; returnByValue = $true; awaitPromise = $true } } | ConvertTo-Json -Depth 8 -Compress
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
    $ct = [System.Threading.CancellationToken]::None
    $this.Socket.SendAsync((New-Object System.ArraySegment[byte] -ArgumentList @(,$bytes)), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).GetAwaiter().GetResult() | Out-Null
    while ($true) {
      $sb = New-Object System.Text.StringBuilder
      while ($true) {
        $recv = $this.Socket.ReceiveAsync((New-Object System.ArraySegment[byte] -ArgumentList @(,$this.Buffer)), $ct).GetAwaiter().GetResult()
        if ($recv.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Close) { return $null }
        [void]$sb.Append([System.Text.Encoding]::UTF8.GetString($this.Buffer, 0, $recv.Count))
        if ($recv.EndOfMessage) { break }
      }
      $msg = $null
      try { $msg = ($sb.ToString() | ConvertFrom-Json) } catch { continue }
      if ($null -ne $msg.id -and $msg.id -eq $nid) {
        if ($null -ne $msg.result -and $null -ne $msg.result.result) { return $msg.result.result.value }
        return $null
      }
    }
    return $null
  }
  [void]Navigate([string]$Url) {
    $this.NextId += 1
    $nid = $this.NextId
    $payload = '{"id":' + $nid + ',"method":"Page.navigate","params":{"url":"' + $Url + '"}}'
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
    $ct = [System.Threading.CancellationToken]::None
    $this.Socket.SendAsync((New-Object System.ArraySegment[byte] -ArgumentList @(,$bytes)), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).GetAwaiter().GetResult() | Out-Null
    Start-Sleep -Milliseconds 200
  }
}

$all = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$pages = @($all | Where-Object { $_.type -eq "page" })
$urlA = "http://127.0.0.1:$Port/?id=$DocId&r=va$([guid]::NewGuid().ToString('N').Substring(0,6))"
$urlB = "http://127.0.0.1:$Port/?id=$DocId&r=vb$([guid]::NewGuid().ToString('N').Substring(0,6))"
Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/new?$([uri]::EscapeDataString($urlB))" -Method Put -TimeoutSec 20 | Out-Null
Start-Sleep -Milliseconds 900
$after = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$tabB = @($after | Where-Object { $_.type -eq "page" -and $_.id -ne $pages[0].id }) | Select-Object -Last 1
$tabA = @($after | Where-Object { $_.type -eq "page" -and $_.id -ne $tabB.id }) | Select-Object -Last 1
$sessionA = [CdpSession]::new($tabA.webSocketDebuggerUrl)
$sessionB = [CdpSession]::new($tabB.webSocketDebuggerUrl)

$openExpr = '(() => { const el = document.querySelector("[data-node-id=\"' + $BlockId + '\"]"); if (!el) return JSON.stringify({ ok: false }); el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })); return JSON.stringify({ ok: true }); })()'
$stateExpr = '(() => { const d = document.querySelector("[data-typst-formula-editor]"); if (!d) return JSON.stringify({ open: false }); const input = d.querySelector("textarea"); const status = d.querySelector(".typst-formula-editor__status"); return JSON.stringify({ open: true, value: input.value, status: status ? status.textContent : null }); })()'
$typeExpr = @"
(() => {
  const d = document.querySelector("[data-typst-formula-editor]");
  if (!d) return JSON.stringify({ ok: false });
  const input = d.querySelector('textarea');
  input.value = __DRAFT__;
  input.selectionStart = input.value.length;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return JSON.stringify({ ok: true, value: input.value });
})()
"@
$saveExpr = '(() => { const d = document.querySelector("[data-typst-formula-editor]"); if (!d) return JSON.stringify({ ok: false }); const b = Array.from(d.querySelectorAll("button")).find((x) => (x.textContent || "").includes("保存")); if (!b || b.disabled) return JSON.stringify({ ok: false, reason: "unavailable" }); b.dispatchEvent(new MouseEvent("click", { bubbles: true })); return JSON.stringify({ ok: true }); })()'

if ($DraftA -eq "") { $DraftA = "\t{ AA + $([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() % 100000) }" }
if ($DraftB -eq "") { $DraftB = "\t{ AA - $([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() % 100000) }" }
$report = [ordered]@{ docId = $DocId; blockId = $BlockId; draftA = $DraftA; draftB = $DraftB; steps = [ordered]@{} }
$sessionA.Navigate($urlA)
$sessionB.Navigate($urlB)
Start-Sleep -Milliseconds $WaitMs
$report.steps.contentBefore = Read-BlockContent

$report.steps.openA = $sessionA.Eval($openExpr)
$report.steps.openB = $sessionB.Eval($openExpr)
Start-Sleep -Milliseconds 1200
$report.steps.dialogA = $sessionA.Eval($stateExpr)
$report.steps.dialogB = $sessionB.Eval($stateExpr)

$draftAJson = ConvertTo-Json -InputObject $DraftA -Compress
$draftBJson = ConvertTo-Json -InputObject $DraftB -Compress
$report.steps.typeA = $sessionA.Eval(($typeExpr -replace '__DRAFT__', $draftAJson))
$report.steps.typeB = $sessionB.Eval(($typeExpr -replace '__DRAFT__', $draftBJson))
Start-Sleep -Milliseconds 800

$report.steps.saveA = $sessionA.Eval($saveExpr)
Start-Sleep -Milliseconds 3000
$report.steps.contentAfterA = Read-BlockContent

$report.steps.saveB = $sessionB.Eval($saveExpr)
Start-Sleep -Milliseconds 3000
$report.steps.contentAfterB = Read-BlockContent
$report.steps.dialogBAfter = $sessionB.Eval($stateExpr)

$failures = @()
if ($report.steps.saveA -notmatch '"ok"\s*:\s*true') { $failures += "视图 A 保存未成功：$($report.steps.saveA)" }
if ($report.steps.contentAfterA -ne $report.draftA) { $failures += "A 保存后内容不是 A 的草稿：$($report.steps.contentAfterA)" }
if ($report.steps.contentAfterB -ne $report.steps.contentAfterA) { $failures += "B 覆盖了 A 的写入（内容变成 $($report.steps.contentAfterB)）" }
$dialogB = $null
try { $dialogB = $report.steps.dialogBAfter | ConvertFrom-Json } catch { }
if ($null -eq $dialogB) { $failures += "B 的对话框状态缺失" }
elseif ($dialogB.open -ne $true) { $failures += "B 被拒后对话框应保持打开" }
elseif ($dialogB.value -ne $report.draftB) { $failures += "B 的草稿丢了：$($dialogB.value)" }
elseif (($dialogB.status -notmatch "外部修改|Changed elsewhere")) { $failures += "B 未给出 stale 提示：$($dialogB.status)" }
$report.assertionFailures = $failures
$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
if ($failures.Count -gt 0) {
  foreach ($failure in $failures) { Write-Output "multiview: FAILED - $failure" }
  exit 1
}
Write-Output "OK"
exit 0
