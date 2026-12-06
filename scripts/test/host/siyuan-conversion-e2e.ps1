# 转换写回端到端门禁（E3-02 × 宿主）
#
# 验证四件事（不含转换逻辑本身——那部分由单元测试覆盖）：
#   1) 读块源：getBlockKramdown 返回的 `$$\n<content>\n$$\n{...}` 能取出公式内容；
#   2) 写回：updateBlock(markdown) 后立刻读回，内容等于目标；
#   3) 重渲染：写回后页面上的公式内容跟着变（无需手动 reload 即可观察到）；
#   4) 外部改动可见性：改写后立刻再读，能读到新值——这是"写前核对源版本"(stale 检测)的前提。
#
# 结束后会把块恢复为原始源，避免留下测试改动。
param(
  # 含空格/反斜杠的公式源通过 JSON 文件传入，避免命令行引号被外层 shell 吃掉。
  [string]$ConfigFile = "",
  [string]$DocId = "",
  [string]$BlockId = "",
  [string]$Source = "",
  [string]$Target = "",
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [int]$Port = 6810,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }

if ($ConfigFile -ne "") {
  $cfg = Get-Content $ConfigFile -Raw | ConvertFrom-Json
  $DocId = [string]$cfg.docId
  $BlockId = [string]$cfg.blockId
  $Source = [string]$cfg.source
  $Target = [string]$cfg.target
  if ($null -ne $cfg.workRoot -and [string]$cfg.workRoot -ne "") { $WorkRoot = [string]$cfg.workRoot }
  if ($null -ne $cfg.port -and [string]$cfg.port -ne "") { $Port = [int]$cfg.port }
}
foreach ($required in @("DocId", "BlockId", "Source", "Target")) {
  if ([string]::IsNullOrEmpty((Get-Variable -Name $required -ValueOnly))) {
    throw "missing required input: $required (use -ConfigFile)"
  }
}

$conf = Get-Content (Join-Path $WorkRoot "ws2\conf\conf.json") -Raw | ConvertFrom-Json
$headers = @{ Authorization = "Token $($conf.api.token)"; "Content-Type" = "application/json" }
$kernel = "http://127.0.0.1:$Port"

function Invoke-Kernel {
  param([string]$Path, [hashtable]$Body)
  return Invoke-RestMethod -Uri "$kernel$Path" -Method Post -Headers $headers -Body ($Body | ConvertTo-Json -Compress -Depth 6) -TimeoutSec 30
}

function Read-BlockContent {
  $response = Invoke-Kernel -Path "/api/block/getBlockKramdown" -Body @{ id = $BlockId }
  if ($response.code -ne 0) { throw "getBlockKramdown failed: $($response.msg)" }
  $kramdown = [string]$response.data.kramdown
  $match = [regex]::Match($kramdown, "(?s)^\s*\$\$\r?\n(.*?)\r?\n\$\$")
  if (-not $match.Success) { throw "kramdown 不是块级公式: $kramdown" }
  return $match.Groups[1].Value
}

function Write-BlockContent {
  param([string]$Content)
  # 注意：PowerShell 里 `$ 是转义序列，拼 "$$" 必须用单引号，否则会写出 "$\$"。
  $markdown = '$$' + "`n" + $Content + "`n" + '$$'
  $response = Invoke-Kernel -Path "/api/block/updateBlock" -Body @{ id = $BlockId; dataType = "markdown"; data = $markdown }
  if ($response.code -ne 0) { throw "updateBlock failed: $($response.msg)" }
  return $response.code
}

# ---- CDP：观察页面上该块的 DOM 状态 ----
$list = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($list | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
if ($null -eq $page) { throw "no page target" }
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null
$buffer = New-Object byte[] 262144
$script:id = 1400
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
function Eval-Expr { param([string]$Expr)
  $script:id += 1
  $payload = @{ id = $script:id; method = "Runtime.evaluate"; params = @{ expression = $Expr; returnByValue = $true; awaitPromise = $true } } | ConvertTo-Json -Depth 8 -Compress
  Send-Raw $payload
  $r = Receive-UntilId -MatchId $script:id
  if ($null -ne $r -and $null -ne $r.result -and $null -ne $r.result.result) { return $r.result.result.value }
  return $null
}

$domProbe = @"
(() => {
  const block = document.querySelector('[data-node-id="$BlockId"]');
  if (!block) return JSON.stringify({ found: false });
  const holder = block.firstElementChild;
  const container = block.querySelector('[data-typst-preview]');
  const katex = block.querySelector('.katex');
  return JSON.stringify({
    found: true,
    content: (block.getAttribute('data-content') || ''),
    claimed: block.hasAttribute('data-render-typst'),
    layout: block.getAttribute('data-typst-layout'),
    hasContainer: !!container,
    containerSvg: !!(container && container.shadowRoot && container.shadowRoot.querySelector('svg')),
    hasKatex: !!katex,
    text: (block.innerText || '').replace(/\s+/g, ' ').slice(0, 60),
    height: holder ? Math.round(holder.getBoundingClientRect().height) : null,
  });
})()
"@

$report = [ordered]@{ docId = $DocId; blockId = $BlockId; source = $Source; target = $Target; steps = [ordered]@{} }

Send-Raw '{"id":1399,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 1399)
Send-Raw ('{"id":1398,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '"}}')
[void](Receive-UntilId -MatchId 1398)
Start-Sleep -Milliseconds 12000

$report.steps.domBefore = Eval-Expr -Expr $domProbe
$readBefore = Read-BlockContent
$report.steps.readBefore = $readBefore
$report.steps.readBeforeMatchesSource = ($readBefore -eq $Source)

try {
  $report.steps.writeCode = Write-BlockContent -Content $Target
  Start-Sleep -Milliseconds 1500
  $readAfter = Read-BlockContent
  $report.steps.readAfterWrite = $readAfter
  $report.steps.readAfterMatchesTarget = ($readAfter -eq $Target)

  Start-Sleep -Milliseconds 4000
  $report.steps.domAfter = Eval-Expr -Expr $domProbe

  # 外部改动可见性：第三方写入后立刻读，应看到新值（stale 检测的前提）
  Write-BlockContent -Content "y + 2" | Out-Null
  Start-Sleep -Milliseconds 800
  $report.steps.readAfterExternalChange = Read-BlockContent
  $report.steps.externalChangeVisible = ($report.steps.readAfterExternalChange -eq "y + 2")
} finally {
  # 恢复原始源
  try {
    Write-BlockContent -Content $Source | Out-Null
    Start-Sleep -Milliseconds 800
    $report.steps.restored = Read-BlockContent
    $report.steps.restoreMatchesSource = ($report.steps.restored -eq $Source)
  } catch {
    $report.steps.restoreError = $_.Exception.Message
  }
}

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
