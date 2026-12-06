# 跨标签同步诊断：信号写入 / 选择器命中 / 手动派发 StorageEvent
#
# 三个问题一次问清：
#   1) A 切档位后，localStorage 里有没有信号？
#   2) B 里 `.protyle-title[data-node-id]` 选择器能不能命中（决定 handler 会不会提前 return）？
#   3) 在 B 里手动 dispatch 一个同 payload 的 StorageEvent，渲染会不会切过去（验证 handler 逻辑本身）？
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [int]$Port = 6810,
  [int]$WaitMs = 10000,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }
$conf = Get-Content (Join-Path $WorkRoot "ws2\conf\conf.json") -Raw | ConvertFrom-Json
$headers = @{ Authorization = "Token $($conf.api.token)"; "Content-Type" = "application/json" }
$body = @{ id = $DocId; attrs = @{ "custom-typstmath" = $null; "custom-katexmath" = $null } } | ConvertTo-Json -Compress
Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/attr/setBlockAttrs" -Method Post -Headers $headers -Body $body -TimeoutSec 30 | Out-Null

$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 3500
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
  $payload = @{ id = $script:id; method = "Runtime.evaluate"; params = @{ expression = $Expr; returnByValue = $true; awaitPromise = $true } } | ConvertTo-Json -Depth 8 -Compress
  Send-Raw $payload
  $r = Receive-UntilId -MatchId $script:id
  if ($null -ne $r -and $null -ne $r.result -and $null -ne $r.result.result) { return $r.result.result.value }
  return $null
}

$report = [ordered]@{ docId = $DocId; steps = [ordered]@{} }
Send-Raw '{"id":3499,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 3499)
Send-Raw ('{"id":3498,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=diag' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 3498)
Start-Sleep -Milliseconds $WaitMs

$report.steps.storageAvailable = Eval-Expr -Expr '(() => { try { localStorage.setItem("__probe","1"); const v = localStorage.getItem("__probe"); localStorage.removeItem("__probe"); return JSON.stringify({ ok: v === "1", origin: location.origin }); } catch (e) { return JSON.stringify({ ok: false, error: String(e) }); } })()'
$report.steps.titleSelector = Eval-Expr -Expr ('(() => { const byId = document.querySelector(".protyle-title[data-node-id=\"" + $DocId + "\"]"); const anyTitle = document.querySelector(".protyle-title"); return JSON.stringify({ byDocId: !!byId, anyTitle: !!anyTitle, titleAttrs: anyTitle ? Array.from(anyTitle.attributes).map((a) => a.name).slice(0, 8) : [] }); })()')

# 手动派发一个信号，验证 handler 逻辑（不依赖浏览器的跨标签事件投递）
$signal = '{"docId":"' + $DocId + '","mode":"typst","at":' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + '}'
$report.steps.signal = $signal
$report.steps.manualDispatch = Eval-Expr -Expr ('(() => { const signal = ' + "'" + $signal + "'" + '; window.dispatchEvent(new StorageEvent("storage", { key: "siyuan-typst-plugin-next:document-mode", newValue: signal })); return JSON.stringify({ dispatched: true }); })()')
Start-Sleep -Milliseconds 4000

$stateProbe = @"
(() => {
  const block = document.querySelector('[data-node-id="$BlockId"]');
  const container = block ? block.querySelector('[data-typst-preview]') : null;
  return JSON.stringify({
    claimed: block ? block.hasAttribute('data-render-typst') : null,
    hasContainer: !!container,
    hasKatex: block ? !!block.querySelector('.katex') : null,
    wysiwygAttrs: (() => { const w = document.querySelector('.protyle-wysiwyg'); return w ? { typst: w.getAttribute('custom-typstmath'), katex: w.getAttribute('custom-katexmath') } : null; })(),
  });
})()
"@
$report.steps.stateAfterDispatch = Eval-Expr -Expr $stateProbe
$report.steps.storageValue = Eval-Expr -Expr 'localStorage.getItem("siyuan-typst-plugin-next:document-mode")'

# 收尾
$body = @{ id = $DocId; attrs = @{ "custom-typstmath" = $null; "custom-katexmath" = $null } } | ConvertTo-Json -Compress
Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/attr/setBlockAttrs" -Method Post -Headers $headers -Body $body -TimeoutSec 30 | Out-Null

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
