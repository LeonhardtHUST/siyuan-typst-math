# E2-04 符号建议列表真机门禁：双击公式 → 输入前缀 → 候选出现 → Enter 插入
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  [string]$Prefix = "alph",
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
$script:id = 7200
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
$report = [ordered]@{ docId = $DocId; blockId = $BlockId; prefix = $Prefix; steps = [ordered]@{} }
Send-Raw '{"id":7199,"method":"Page.enable","params":{}}'
[void](Receive-UntilId -MatchId 7199)
Send-Raw ('{"id":7198,"method":"Page.navigate","params":{"url":"http://127.0.0.1:' + $Port + '/?id=' + $DocId + '&r=sug' + [guid]::NewGuid().ToString('N').Substring(0,6) + '"}}')
[void](Receive-UntilId -MatchId 7198)
Start-Sleep -Milliseconds $WaitMs

$open = @"
(() => {
  const el = document.querySelector('[data-node-id="$BlockId"]');
  if (!el) return JSON.stringify({ ok: false });
  el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  return JSON.stringify({ ok: true, claimed: el.hasAttribute('data-render-typst') });
})()
"@
$report.steps.open = Eval-Expr -Expr $open
Start-Sleep -Milliseconds 800

$type = @"
(() => {
  const d = document.querySelector('[data-typst-formula-editor]');
  if (!d) return JSON.stringify({ ok: false, reason: 'no-dialog' });
  const input = d.querySelector('textarea');
  input.focus();
  input.value = '$Prefix';
  input.selectionStart = input.value.length;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const list = d.querySelector('.typst-formula-editor__suggestions');
  const items = Array.from(list ? list.querySelectorAll('[data-index]') : []).map((el) => (el.textContent || '').trim());
  return JSON.stringify({ ok: true, count: items.length, items: items.slice(0, 4), active: (list ? list.getAttribute('data-suggestions') : null) });
})()
"@
$report.steps.type = Eval-Expr -Expr $type

$apply = @'
(() => {
  const d = document.querySelector('[data-typst-formula-editor]');
  if (!d) return JSON.stringify({ ok: false });
  const input = d.querySelector('textarea');
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  return JSON.stringify({ ok: true, value: input.value });
})()
'@
$report.steps.apply = Eval-Expr -Expr $apply

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
