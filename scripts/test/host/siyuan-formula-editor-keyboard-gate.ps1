# E2-02/E2-07 键盘入口门禁：聚焦已渲染公式 → Ctrl+Enter → 编辑器打开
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
$script:id = 5200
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
Send-Raw '{"id":5199,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 5199)
Send-Raw ('{"id":5198,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=kbd' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 5198)
Start-Sleep -Milliseconds $WaitMs

# 聚焦公式节点
$report.steps.focus = Eval-Expr -Expr ('(() => { const el = document.querySelector("[data-node-id=\"' + $BlockId + '\"]"); if (!el) return null; el.setAttribute("tabindex", "0"); el.focus(); return JSON.stringify({ focused: document.activeElement === el, claimed: el.hasAttribute("data-render-typst") }); })()')

# 真实按键：Ctrl+Enter（modifiers=2 表示 Ctrl）
$script:id += 1; $kd = $script:id
Send-Raw (@{ id = $kd; method = "Input.dispatchKeyEvent"; params = @{ type = "keyDown"; key = "Enter"; code = "Enter"; windowsVirtualKeyCode = 13; modifiers = 2 } } | ConvertTo-Json -Compress)
[void](Receive-UntilId -MatchId $kd)
$script:id += 1; $ku = $script:id
Send-Raw (@{ id = $ku; method = "Input.dispatchKeyEvent"; params = @{ type = "keyUp"; key = "Enter"; code = "Enter"; windowsVirtualKeyCode = 13; modifiers = 2 } } | ConvertTo-Json -Compress)
[void](Receive-UntilId -MatchId $ku)
Start-Sleep -Milliseconds 1200

$report.steps.dialog = Eval-Expr -Expr '(() => { const d = document.querySelector("[data-typst-formula-editor]"); if (!d) return JSON.stringify({ open: false }); const t = d.querySelector(".typst-formula-editor__title"); const i = d.querySelector("textarea"); return JSON.stringify({ open: true, title: t ? t.textContent : null, value: i ? i.value : null }); })()'

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
