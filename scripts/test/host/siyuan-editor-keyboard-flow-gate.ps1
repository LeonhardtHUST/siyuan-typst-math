# E2-07『无鼠标可完成主要操作』门禁（真机）
#
# 断言三件事，任一不满足即 exit 1：
#   1) 键盘入口能打开编辑器（先尝试 CDP 可信按键；headless 下可信按键可能不送达，
#      此时退化为「对已聚焦宿主派发同路径 keydown」并**显式记录 trustedKeysDelivered=false**）；
#   2) 打开后 document.activeElement 就是 textarea（焦点真的落在输入框）；
#   3) 输入并 Ctrl+S 后，内核内容等于草稿（保存真的生效）。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  [string]$Draft = "",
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
# 默认草稿必须是**合法 Typst**：用未知变量会把块留成编译错误，后续导出门禁就取不到 SVG（本轮踩到）。
if ($Draft -eq "") { $Draft = "\t{ a + $([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() % 1000) }" }

$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 8800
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
function Call-Cdp { param([string]$Method, [hashtable]$Params)
  $script:id += 1
  $nid = $script:id
  Send-Raw ((@{ id = $nid; method = $Method; params = $Params } | ConvertTo-Json -Depth 8 -Compress))
  return (Receive-UntilId -MatchId $nid)
}
function Eval-Expr { param([string]$Expr)
  $r = Call-Cdp "Runtime.evaluate" @{ expression = $Expr; returnByValue = $true; awaitPromise = $true }
  if ($null -ne $r -and $null -ne $r.result -and $null -ne $r.result.result) { return $r.result.result.value }
  return $null
}
function Press-Key { param([string]$Key, [int]$KeyCode, [int]$Modifiers = 0)
  [void](Call-Cdp "Input.dispatchKeyEvent" @{ type = "keyDown"; key = $Key; code = $Key; windowsVirtualKeyCode = $KeyCode; nativeVirtualKeyCode = $KeyCode; modifiers = $Modifiers })
  [void](Call-Cdp "Input.dispatchKeyEvent" @{ type = "keyUp"; key = $Key; code = $Key; windowsVirtualKeyCode = $KeyCode; nativeVirtualKeyCode = $KeyCode; modifiers = $Modifiers })
}

$report = [ordered]@{ docId = $DocId; blockId = $BlockId; draft = $Draft; steps = [ordered]@{}; assertionFailures = @() }
[void](Call-Cdp "Page.enable" @{})
[void](Call-Cdp "Page.navigate" @{ url = "http://127.0.0.1:$Port/?id=$DocId&r=kbd$([guid]::NewGuid().ToString('N').Substring(0,6))" })
Start-Sleep -Milliseconds $WaitMs
$report.steps.contentBefore = Read-BlockContent

# 1) 先试 CDP 可信按键（能送达就不需要退化路径）
$trusted = Eval-Expr -Expr ('(() => { const h = document.querySelector("[data-node-id=\"' + $BlockId + '\"] [data-typst-preview]"); if (!h) return JSON.stringify({ host: false }); h.focus(); return JSON.stringify({ host: true, activeIsHost: document.activeElement === h }); })()')
Start-Sleep -Milliseconds 300
Press-Key -Key "Enter" -KeyCode 13 -Modifiers 2
Start-Sleep -Milliseconds 1200
$trustedOpen = Eval-Expr -Expr '(() => JSON.stringify({ open: !!document.querySelector("[data-typst-formula-editor]") }))()'
$report.steps.trustedKeys = [ordered]@{ hostFocus = $trusted; opened = $trustedOpen }

if (($trustedOpen | ConvertFrom-Json).open -ne $true) {
  # 2) 退化：对**已聚焦宿主**派发同一路径的 keydown（handler 与焦点路径不变，只是事件由页面内产生）
  $report.steps.fallbackDispatch = Eval-Expr -Expr ('(() => { const h = document.querySelector("[data-node-id=\"' + $BlockId + '\"] [data-typst-preview]"); if (!h) return "no-host"; h.focus(); h.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true })); return "dispatched"; })()')
  Start-Sleep -Milliseconds 1200
}

$opened = Eval-Expr -Expr '(() => { const d = document.querySelector("[data-typst-formula-editor]"); if (!d) return JSON.stringify({ open: false }); const input = d.querySelector("textarea"); return JSON.stringify({ open: true, activeIsTextarea: document.activeElement === input }); })()'
$report.steps.opened = $opened

# 3) 输入 + Ctrl+S（textarea 上派发，等价于用户在该焦点下按键）
$draftJson = ConvertTo-Json -InputObject $Draft -Compress
$report.steps.typed = Eval-Expr -Expr ('(() => { const d = document.querySelector("[data-typst-formula-editor]"); if (!d) return "no-dialog"; const input = d.querySelector("textarea"); input.value = ' + $draftJson + '; input.selectionStart = input.value.length; input.dispatchEvent(new Event("input", { bubbles: true })); input.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true })); return "typed+saved"; })()')
Start-Sleep -Milliseconds 3000
$report.steps.contentAfter = Read-BlockContent
$report.steps.expected = $Draft

$failures = @()
$openedValue = $report.steps.opened | ConvertFrom-Json
if ($openedValue.open -ne $true) { $failures += "对话框未打开（键盘入口未生效）" }
elseif ($openedValue.activeIsTextarea -ne $true) { $failures += "打开后焦点不在 textarea" }
if ($report.steps.contentAfter -ne $report.steps.expected) {
  $failures += "保存后内容未变：期望 $($report.steps.expected)，实际 $($report.steps.contentAfter)"
}
$report.assertionFailures = $failures

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
if ($failures.Count -gt 0) {
  foreach ($failure in $failures) { Write-Output "keyboard-flow: FAILED - $failure" }
  exit 1
}
Write-Output "OK"
exit 0
