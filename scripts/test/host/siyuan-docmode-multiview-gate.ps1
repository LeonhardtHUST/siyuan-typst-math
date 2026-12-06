# E2-01 跨视图切换门禁：同一文档两个标签，A 切档位后 B 必须跟随
#
# 步骤：
#   1) 用内核 API 把文档置为「跟随全局」并把全局档位设成 katex-first；
#   2) 打开两个标签（A/B）都指向该文档，确认两边都是宿主 KaTeX；
#   3) 在 A 里通过文档菜单点「本文件强制 Typst」；
#   4) 等待广播，检查 B 是否也切到插件 Typst。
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
function Set-DocAttrs {
  param([hashtable]$Attrs)
  $body = @{ id = $DocId; attrs = $Attrs } | ConvertTo-Json -Compress -Depth 5
  Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/attr/setBlockAttrs" -Method Post -Headers $headers -Body $body -TimeoutSec 30 | Out-Null
}

class CdpSession {
  [System.Net.WebSockets.ClientWebSocket]$Socket
  [int]$NextId
  [byte[]]$Buffer

  CdpSession([string]$Url) {
    $this.Socket = New-Object System.Net.WebSockets.ClientWebSocket
    $this.NextId = 3100
    $this.Buffer = New-Object byte[] 262144
    $ct = [System.Threading.CancellationToken]::None
    $this.Socket.ConnectAsync([Uri]$Url, $ct).GetAwaiter().GetResult() | Out-Null
  }

  [void]SendRaw([string]$Json) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($Json)
    $ct = [System.Threading.CancellationToken]::None
    $this.Socket.SendAsync((New-Object System.ArraySegment[byte] -ArgumentList @(,$bytes)), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).GetAwaiter().GetResult() | Out-Null
  }

  [object]ReceiveUntilId([int]$MatchId) {
    $ct = [System.Threading.CancellationToken]::None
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
      if ($null -ne $msg.id -and $msg.id -eq $MatchId) { return $msg }
    }
    return $null
  }

  [object]Eval([string]$Expr) {
    $this.NextId += 1
    $nid = $this.NextId
    $payload = @{ id = $nid; method = "Runtime.evaluate"; params = @{ expression = $Expr; returnByValue = $true; awaitPromise = $true } } | ConvertTo-Json -Depth 8 -Compress
    $this.SendRaw($payload)
    $r = $this.ReceiveUntilId($nid)
    if ($null -ne $r -and $null -ne $r.result -and $null -ne $r.result.result) { return $r.result.result.value }
    return $null
  }

  [void]Navigate([string]$Url) {
    $this.NextId += 1
    $nid = $this.NextId
    $this.SendRaw(('{"id":' + $nid + ',"method":"Page.navigate","params":{"url":"' + $Url + '"}}'))
    [void]$this.ReceiveUntilId($nid)
  }
}

# 打开两个标签（第二个用 /json/new 新建 target）
$existing = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$pages = @($existing | Where-Object { $_.type -eq "page" })
$urlA = "http://127.0.0.1:$Port/?id=$DocId&r=a$([guid]::NewGuid().ToString('N').Substring(0,6))"
$urlB = "http://127.0.0.1:$Port/?id=$DocId&r=b$([guid]::NewGuid().ToString('N').Substring(0,6))"
Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/new?$([uri]::EscapeDataString($urlB))" -Method Put -TimeoutSec 20 | Out-Null
Start-Sleep -Milliseconds 800
$after = Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/list" -TimeoutSec 10
$tabB = @($after | Where-Object { $_.type -eq "page" -and $_.id -ne $pages[0].id }) | Select-Object -Last 1
$tabA = @($after | Where-Object { $_.type -eq "page" -and $_.id -ne $tabB.id }) | Select-Object -Last 1

$sessionA = [CdpSession]::new($tabA.webSocketDebuggerUrl)
$sessionB = [CdpSession]::new($tabB.webSocketDebuggerUrl)

$stateProbe = @"
(() => {
  const block = document.querySelector('[data-node-id="$BlockId"]');
  const container = block ? block.querySelector('[data-typst-preview]') : null;
  const svg = container && container.shadowRoot ? container.shadowRoot.querySelector('svg') : null;
  return JSON.stringify({
    href: location.href,
    claimed: block ? block.hasAttribute('data-render-typst') : null,
    hasContainer: !!container,
    hasSvg: !!svg,
    hasKatex: block ? !!block.querySelector('.katex') : null,
  });
})()
"@

$report = [ordered]@{ docId = $DocId; blockId = $BlockId; steps = [ordered]@{} }

Set-DocAttrs -Attrs @{ "custom-typstmath" = $null; "custom-katexmath" = $null }
$sessionA.Navigate($urlA)
$sessionB.Navigate($urlB)
Start-Sleep -Milliseconds $WaitMs
[void]$sessionA.Eval("window.__typstNextRenderMode && window.__typstNextRenderMode.set('katex-first')")
Start-Sleep -Milliseconds 1500
$sessionA.Navigate($urlA)
$sessionB.Navigate($urlB)
Start-Sleep -Milliseconds $WaitMs

$report.steps.beforeA = $sessionA.Eval($stateProbe)
$report.steps.beforeB = $sessionB.Eval($stateProbe)

# 在 A 里打开文档菜单并点「本文件强制 Typst」
$openMenu = @'
(() => {
  const el = document.querySelector(".protyle-title__icon");
  if (!el) return JSON.stringify({ opened: false });
  el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  return JSON.stringify({ opened: true });
})()
'@
$clickTypst = @'
(() => {
  const norm = (el) => (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  const items = Array.from(document.querySelectorAll(".b3-menu__item, [class*='menu__item']"))
    .filter((el) => norm(el).indexOf("数学渲染") === 0 && norm(el).length < 40);
  if (items.length < 2) return JSON.stringify({ clicked: false, count: items.length });
  items[1].dispatchEvent(new MouseEvent("click", { bubbles: true }));
  return JSON.stringify({ clicked: true, text: norm(items[1]) });
})()
'@
$report.steps.openMenuA = $sessionA.Eval($openMenu)
Start-Sleep -Milliseconds 900
$report.steps.clickA = $sessionA.Eval($clickTypst)
Start-Sleep -Milliseconds 5000

$report.steps.afterA = $sessionA.Eval($stateProbe)
$report.steps.afterB = $sessionB.Eval($stateProbe)

# 收尾：恢复跟随
Set-DocAttrs -Attrs @{ "custom-typstmath" = $null; "custom-katexmath" = $null }

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
