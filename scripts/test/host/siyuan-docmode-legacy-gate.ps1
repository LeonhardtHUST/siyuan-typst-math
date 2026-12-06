# E2-01 旧标记兼容门禁（真机）
#
# 一次只验一种形态，由参数指定：
#   -AttrsJson '{"custom-typstmath":"true"}'   旧取值写法（true/yes/on）
#   -AttrsJson '{"custom-katexmath":"no"}'     旧关闭写法（no/off）
#   -AttrsJson '{}'                            不加属性，靠文档头标记 <!-- typst-math -->
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  # 属性 JSON 从文件读：中文/引号经 cmd 传参会损坏（本项目已多次踩到）。
  [string]$AttrsFile = "",
  [string]$AttrsJson = "{}",
  [ValidateSet("katex-first", "typst-first")][string]$GlobalMode = "katex-first",
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [int]$Port = 6810,
  [int]$WaitMs = 10000,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }
$conf = Get-Content (Join-Path $WorkRoot "ws2\conf\conf.json") -Raw | ConvertFrom-Json
$headers = @{ Authorization = "Token $($conf.api.token)"; "Content-Type" = "application/json" }

# 先把两个属性都清掉，再写入本次要测的属性
$clearBody = @{ id = $DocId; attrs = @{ "custom-typstmath" = $null; "custom-katexmath" = $null } } | ConvertTo-Json -Compress
Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/attr/setBlockAttrs" -Method Post -Headers $headers -Body $clearBody -TimeoutSec 30 | Out-Null
if ($AttrsFile -ne "") {
  $AttrsJson = Get-Content $AttrsFile -Raw
}
if ($AttrsJson -ne "{}" -and $AttrsJson.Trim() -ne "{}") {
  $parsed = $AttrsJson | ConvertFrom-Json
  $attrs = @{}
  foreach ($property in $parsed.PSObject.Properties) { $attrs[$property.Name] = [string]$property.Value }
  $setBody = @{ id = $DocId; attrs = $attrs } | ConvertTo-Json -Compress -Depth 5
  Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/attr/setBlockAttrs" -Method Post -Headers $headers -Body $setBody -TimeoutSec 30 | Out-Null
}

$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 3700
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

$report = [ordered]@{ docId = $DocId; attrs = $AttrsJson; globalMode = $GlobalMode; steps = [ordered]@{} }
Send-Raw '{"id":3699,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 3699)
Send-Raw ('{"id":3698,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=legacy' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 3698)
Start-Sleep -Milliseconds $WaitMs
[void](Eval-Expr -Expr "window.__typstNextRenderMode && window.__typstNextRenderMode.set('$GlobalMode')")
Start-Sleep -Milliseconds 1200
Send-Raw ('{"id":3697,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=legacy2' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 3697)
Start-Sleep -Milliseconds $WaitMs

$stateProbe = @"
(() => {
  const block = document.querySelector('[data-node-id="$BlockId"]');
  const container = block ? block.querySelector('[data-typst-preview]') : null;
  const wysiwyg = document.querySelector('.protyle-wysiwyg');
  return JSON.stringify({
    claimed: block ? block.hasAttribute('data-render-typst') : null,
    hasContainer: !!container,
    hasKatex: block ? !!block.querySelector('.katex') : null,
    layout: block ? block.getAttribute('data-typst-layout') : null,
    globalMode: window.__typstNextRenderMode ? window.__typstNextRenderMode.get() : null,
    wysiwygAttrs: wysiwyg ? { typst: wysiwyg.getAttribute('custom-typstmath'), katex: wysiwyg.getAttribute('custom-katexmath') } : null,
    hasMarkerBlock: wysiwyg ? Array.from(wysiwyg.children).slice(0, 5).some((el) => /<!--\\s*typst-math\\s*-->/.test(el.innerHTML || '') || /typst-math/.test(el.textContent || '')) : null,
  });
})()
"@
$report.steps.state = Eval-Expr -Expr $stateProbe

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
