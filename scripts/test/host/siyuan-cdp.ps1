param(
  [Parameter(Mandatory=$true)][string]$Url,
  [int]$WaitMs = 20000,
  [string]$OutFile = ""
)

$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }

$targets = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$page = @($targets | Where-Object { $_.type -eq "page" }) | Select-Object -First 1
if ($null -eq $page) { throw "no page target" }

$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).GetAwaiter().GetResult() | Out-Null

$buffer = New-Object byte[] 262144
$script:events = New-Object System.Collections.ArrayList

function Send-Raw {
  param([string]$Json)
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($Json)
  $seg = New-Object System.ArraySegment[byte] -ArgumentList @(,$bytes)
  $ws.SendAsync($seg, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).GetAwaiter().GetResult() | Out-Null
}

# 阻塞读取下一条完整消息（不取消接收，避免 WebSocket 进入 Aborted）
function Receive-Message {
  $sb = New-Object System.Text.StringBuilder
  while ($true) {
    $seg = New-Object System.ArraySegment[byte] -ArgumentList @(,$buffer)
    $recv = $ws.ReceiveAsync($seg, $ct).GetAwaiter().GetResult()
    if ($recv.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Close) { return $null }
    [void]$sb.Append([System.Text.Encoding]::UTF8.GetString($buffer, 0, $recv.Count))
    if ($recv.EndOfMessage) { return $sb.ToString() }
  }
}

function Collect-Event {
  param($Msg)
  if ($null -eq $Msg) { return }
  if ($Msg.method -eq "Runtime.consoleAPICalled") {
    $parts = @()
    foreach ($a in $Msg.params.args) {
      if ($null -ne $a.value) { $parts += [string]$a.value }
      elseif ($null -ne $a.description) { $parts += [string]$a.description }
    }
    $line = ("console.{0}: {1}" -f $Msg.params.type, (($parts -join " ") -replace "\s+", " "))
    [void]$script:events.Add($line.Substring(0, [Math]::Min(280, $line.Length)))
  }
  elseif ($Msg.method -eq "Runtime.exceptionThrown") {
    $desc = [string]$Msg.params.exceptionDetails.exception.description
    [void]$script:events.Add(("exception: " + (($Msg.params.exceptionDetails.text) -replace "\s+", " ") + " " + (($desc) -replace "\s+", " ")).Substring(0, [Math]::Min(280, 300)))
  }
  elseif ($Msg.method -eq "Network.responseReceived") {
    $u = [string]$Msg.params.response.url
    if ($u -match "typst|\.mjs|\.wasm|fonts/") {
      [void]$script:events.Add(("net {0} {1}" -f $Msg.params.response.status, $u))
    }
  }
  elseif ($Msg.method -eq "Network.loadingFailed") {
    [void]$script:events.Add(("netfail {0}" -f $Msg.params.errorText))
  }
}

function Receive-UntilId {
  param([int]$MatchId)
  while ($true) {
    $text = Receive-Message
    if ($null -eq $text) { return $null }
    if ([string]::IsNullOrWhiteSpace($text)) { continue }
    $msg = $null
    try { $msg = $text | ConvertFrom-Json } catch { continue }
    Collect-Event -Msg $msg
    if ($null -ne $msg.id -and $msg.id -eq $MatchId) { return $msg }
  }
}

Send-Raw '{"id":1,"method":"Runtime.enable","params":{}}'
[void](Receive-UntilId -MatchId 1)
Send-Raw '{"id":2,"method":"Network.enable","params":{}}'
[void](Receive-UntilId -MatchId 2)
Send-Raw ('{"id":3,"method":"Page.navigate","params":{"url":"' + $Url + '"}}')
[void](Receive-UntilId -MatchId 3)

# 真实时间等待：期间控制台/网络事件在 socket 上排队
Start-Sleep -Milliseconds $WaitMs

$expr = @'
(() => {
  const out = {
    url: location.href,
    startup: document.documentElement.getAttribute("data-startup-state"),
    frontend: document.documentElement.getAttribute("data-frontend"),
    pluginStyle: !!document.getElementById("siyuan-typst-plugin-next-style"),
    renderMode: (window.__typstNextRenderMode && typeof window.__typstNextRenderMode.get === "function") ? window.__typstNextRenderMode.get() : null,
    resources: performance.getEntriesByType("resource").map(e => e.name).filter(n => n.indexOf("typst") >= 0 || n.indexOf(".mjs") >= 0 || n.indexOf(".wasm") >= 0 || n.indexOf("fonts/") >= 0).slice(0, 20),
    math: [],
    diagnostics: [],
  };
  const nodes = Array.from(document.querySelectorAll('[data-type="NodeMathBlock"], span[data-type="inline-math"]'));
  for (const n of nodes) {
    const sr = n.shadowRoot;
    const svg = sr ? sr.querySelector("svg") : null;
    out.math.push({
      kind: n.tagName === "DIV" ? "block" : "inline",
      content: (n.getAttribute("data-content") || "").slice(0, 40),
      renderKey: n.hasAttribute("data-render-typst"),
      diagnostic: n.hasAttribute("data-typst-diagnostic"),
      fallback: n.hasAttribute("data-typst-katex-fallback"),
      hasShadow: !!sr,
      shadowSvg: !!svg,
      shadowHasScript: sr ? !!sr.querySelector("script") : false,
      shadowHtmlLen: sr ? sr.innerHTML.length : 0,
      diagAttr: (n.getAttribute("data-typst-diagnostic") || "").slice(0, 200),
      text: (n.textContent || "").replace(/\s+/g, " ").slice(0, 100),
    });
  }
  for (const el of Array.from(document.querySelectorAll("[data-typst-diagnostic]"))) {
    out.diagnostics.push(((el.getAttribute("data-typst-diagnostic") || "") + " :: " + (el.textContent || "")).replace(/\s+/g, " ").slice(0, 220));
  }
  return JSON.stringify(out);
})()
'@

$msg = @{ id = 4; method = "Runtime.evaluate"; params = @{ expression = $expr; returnByValue = $true; awaitPromise = $true } } | ConvertTo-Json -Depth 8 -Compress
Send-Raw $msg
$eval = Receive-UntilId -MatchId 4

$value = $null
if ($null -ne $eval -and $null -ne $eval.result -and $null -ne $eval.result.result) { $value = $eval.result.result.value }

$report = [ordered]@{ url = $Url; page = $value; events = $script:events }
$json = $report | ConvertTo-Json -Depth 8
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output $json
