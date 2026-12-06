param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [int]$Port = 6810,
  [int]$WaitMs = 20000,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }

$conf = Get-Content (Join-Path $WorkRoot "ws2\conf\conf.json") -Raw | ConvertFrom-Json
$headers = @{ Authorization = "Token $($conf.api.token)"; "Content-Type" = "application/json" }
$kernel = "http://127.0.0.1:$Port"
$targetUrl = "http://127.0.0.1:$Port/?id=$DocId"

function Get-Targets { Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10 }
function Get-WorkerCount { @((Get-Targets) | Where-Object { $_.type -eq "worker" }).Count }

$list = Get-Targets
$page = @($list | Where-Object { $_.type -eq "page" -and $_.url -like "*$DocId*" }) | Select-Object -First 1
if ($null -eq $page) { $page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1 }
if ($null -eq $page) { throw "no page target" }

$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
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
$script:id = 500
function Eval-Expr { param([string]$Expr)
  $script:id += 1
  $payload = @{ id = $script:id; method = "Runtime.evaluate"; params = @{ expression = $Expr; returnByValue = $true; awaitPromise = $true } } | ConvertTo-Json -Depth 8 -Compress
  Send-Raw $payload
  $r = Receive-UntilId -MatchId $script:id
  if ($null -ne $r -and $null -ne $r.result -and $null -ne $r.result.result) { return $r.result.result.value }
  if ($null -ne $r -and $null -ne $r.result -and $null -ne $r.result.exceptionDetails) { return ("EXC: " + $r.result.exceptionDetails.text) }
  return $null
}
function Set-Petal { param([bool]$Enabled)
  $body = @{ packageName = "siyuan-typst-plugin-next"; enabled = $Enabled; app = "diag-probe" } | ConvertTo-Json -Compress
  return (Invoke-RestMethod -Uri "$kernel/api/petal/setPetalEnabled" -Method Post -Headers $headers -Body $body -TimeoutSec 20).code
}

$stateExpr = @'
(() => {
  const nodes = Array.from(document.querySelectorAll('[data-type="NodeMathBlock"], span[data-type="inline-math"]'));
  const blocks = Array.from(document.querySelectorAll('[data-type="NodeMathBlock"]'));
  return JSON.stringify({
    href: location.href,
    style: !!document.getElementById("siyuan-typst-plugin-next-style"),
    modeApi: typeof window.__typstNextRenderMode,
    protyle: typeof window.Protyle,
    mathRender: (window.Protyle && typeof window.Protyle.mathRender),
    containers: document.querySelectorAll('[data-typst-preview]').length,
    claimed: nodes.filter(n => n.hasAttribute("data-render-typst")).length,
    heights: blocks.map(b => { const h = b.firstElementChild; const r = h ? h.getBoundingClientRect() : null; return r ? Math.round(r.height) : null; }),
    katex: blocks.filter(b => !!b.querySelector(".katex")).length,
    blockCount: blocks.length,
    inlineWidth: Array.from(document.querySelectorAll('span[data-type="inline-math"]')).map(s => Math.round(s.getBoundingClientRect().width))
  });
})()
'@

$report = [ordered]@{ docId = $DocId; steps = [ordered]@{} }
Send-Raw '{"id":499,"method":"Runtime.enable","params":{}}'
[void](Receive-UntilId -MatchId 499)
Send-Raw ('{"id":498,"method":"Page.navigate","params":{"url":"' + $targetUrl + '"}}')
[void](Receive-UntilId -MatchId 498)
Start-Sleep -Milliseconds $WaitMs

$report.steps.rendered = Eval-Expr -Expr $stateExpr
$report.steps.workersRendered = Get-WorkerCount


$cycleExpr = @'
(() => {
  const blocks = Array.from(document.querySelectorAll('[data-type="NodeMathBlock"]'));
  return JSON.stringify({
    containers: document.querySelectorAll('[data-typst-preview]').length,
    claimed: blocks.filter(b => b.hasAttribute("data-render-typst")).length,
    katex: blocks.filter(b => !!b.querySelector(".katex")).length,
    holderChildren: blocks.map(b => { const h = b.firstElementChild; return h ? h.children.length : -1; }),
    holderHeights: blocks.map(b => { const h = b.firstElementChild; const r = h ? h.getBoundingClientRect() : null; return r ? Math.round(r.height) : null; }),
    styleNode: document.querySelectorAll('#siyuan-typst-plugin-next-style').length,
    totalNodes: document.querySelectorAll("[data-node-id]").length,
  });
})()
'@
$cycles = @()
for ($i = 1; $i -le 3; $i++) {
  $off = Set-Petal -Enabled $false
  Start-Sleep -Milliseconds 5000
  $a = Eval-Expr -Expr $cycleExpr
  $on = Set-Petal -Enabled $true
  Start-Sleep -Milliseconds 11000
  $b = Eval-Expr -Expr $cycleExpr
  $cycles += [ordered]@{ round = $i; offCode = $off; afterUnload = $a; onCode = $on; afterReenable = $b; workers = (Get-WorkerCount) }
}
$report.steps.cycles = $cycles
$json = $report | ConvertTo-Json -Depth 12
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
