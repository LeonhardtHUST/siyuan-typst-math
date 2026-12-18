# E1-01 stock Web: cold navigation, native/Typst formats, CJK glyph ink, read-back isolation.
# Writes only a new, explicitly identified synthetic doc; -DocId reuses an existing fixture read-only.
param(
  [Parameter(Mandatory=$true)][string]$Workspace,
  [Parameter(Mandatory=$true)][string]$Notebook,
  [Parameter(Mandatory=$true)][string]$OutFile,
  [string]$DocId = "",
  [string]$ExpectedVersion = "",
  [int]$Port = 6810,
  [int]$DebugPort = 9222
)
$ErrorActionPreference = "Stop"
$repo = Join-Path $PSScriptRoot "../../.."
if (-not $ExpectedVersion) {
  $ExpectedVersion = (Get-Content -Raw -LiteralPath (Join-Path $repo "siyuan-target.json") | ConvertFrom-Json).version
}
if ($ExpectedVersion -notmatch '^\d+\.\d+\.\d+$') { throw "Invalid target version" }
$pluginName = (Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $repo "plugin.json") | ConvertFrom-Json).name
if ($pluginName -notmatch '^[a-z0-9-]+$') { throw "Invalid plugin name" }
$utf8 = New-Object System.Text.UTF8Encoding $false
$origin = "http://127.0.0.1:$Port"
$debugOrigin = "http://127.0.0.1:$DebugPort"
$idPattern = '^\d{14}-[a-z0-9]{7}$'
if ($Notebook -notmatch $idPattern -or ($DocId -ne "" -and $DocId -notmatch $idPattern)) { throw "Invalid fixture ID" }
if (Test-Path -LiteralPath $OutFile) { throw "Evidence destination already exists" }
if (-not (Test-Path -LiteralPath (Join-Path $Workspace "data\$Notebook") -PathType Container)) {
  throw "Fixture notebook is absent from the explicit workspace"
}
$expectedWorkspace = (Resolve-Path -LiteralPath $Workspace).Path.TrimEnd('\')
$pids = @(Get-NetTCPConnection -State Listen -LocalPort $Port | Select-Object -ExpandProperty OwningProcess -Unique)
if ($pids.Count -ne 1) { throw "Fixture kernel listener is not unique" }
$kernel = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $pids[0])
$arg = [regex]::Match([string]$kernel.CommandLine, '(?:^|\s)(?:"--workspace=([^"\r\n]+)"|--workspace="([^"\r\n]+)"|--workspace=([^\s"]+))(?=\s|$)')
$actualWorkspace = if ($arg.Success) { (Resolve-Path -LiteralPath (@($arg.Groups | Select-Object -Skip 1 | Where-Object Success)[0].Value)).Path.TrimEnd('\') } else { "" }
if ($kernel.Name -notmatch '^siyuan(?:-kernel)?\.exe$' -or $actualWorkspace -ine $expectedWorkspace) {
  throw "Listening kernel is not using the explicit fixture workspace"
}

function Kernel-Post([string]$Path, [hashtable]$Body) {
  $bytes = $utf8.GetBytes(($Body | ConvertTo-Json -Depth 8 -Compress))
  $r = Invoke-RestMethod -Uri ($origin + $Path) -Method Post -ContentType 'application/json; charset=utf-8' -Body $bytes -TimeoutSec 10
  if ($null -eq $r -or $r.code -ne 0) { throw "Fixture kernel request failed: $Path ($($r.code))" }
  return $r.data
}
function Assert-FixtureRoot([string]$Id, [switch]$WaitForIndex) {
  $deadline = [Diagnostics.Stopwatch]::StartNew()
  do {
    $row = @(Kernel-Post '/api/query/sql' @{stmt = "select id, box, type from blocks where id = '$Id'"})
    if ($row.Count -eq 1 -and $row[0].type -eq 'd' -and $row[0].box -eq $Notebook) { return }
    if ($row.Count -ne 0 -or -not $WaitForIndex) { break }
    Start-Sleep -Milliseconds 200
  } while ($deadline.ElapsedMilliseconds -lt 8000)
  throw "Document is not indexed in the fixture notebook ($Id)"
}
function Get-FixtureBlocks([string]$Id) {
  return @(Kernel-Post '/api/query/sql' @{stmt = "select id, type from blocks where root_id = '$Id' and type in ('m','p') order by id"})
}
function Snapshot-Fixture([string]$Id) {
  $rows = @(Get-FixtureBlocks $Id)
  return [ordered]@{
    docId = $Id
    attrs = Kernel-Post '/api/attr/getBlockAttrs' @{id = $Id}
    blocks = @($rows | ForEach-Object {
      $blockId = $_.id
      $block = Kernel-Post '/api/block/getBlockKramdown' @{id = $blockId}
      if ($block.id -ne $blockId -or [string]::IsNullOrEmpty($block.kramdown)) { throw "Empty or mismatched block readback: $blockId" }
      [ordered]@{ id = $blockId; type = $_.type; kramdown = $block.kramdown; attrs = Kernel-Post '/api/attr/getBlockAttrs' @{id = $blockId} }
    })
  }
}
function Get-ArtifactHash([string]$Path) {
  $client = New-Object System.Net.WebClient
  $hash = [Security.Cryptography.SHA256]::Create()
  try {
    return [BitConverter]::ToString($hash.ComputeHash($client.DownloadData("$origin/plugins/$pluginName/$Path"))).Replace('-', '').ToLowerInvariant()
  } finally { $hash.Dispose(); $client.Dispose() }
}

$cjk = 'A' + [char]0x9149 + [char]0x9608
$fixture = @'
Plain $c+d$ and explicit $\t{ a+b }$ inline.

$$
\t{ a+b }
$$

$$
\t{ mat(1,2;3,4) }
$$

$$
\traw{ #rect(width: 19pt, height: 7pt, fill: red, stroke: none) }
$$

$$
\t{ "CJK_PLACEHOLDER" }
$$
'@.Replace('CJK_PLACEHOLDER', $cjk)
$fixtureTag = 'e1-01-format-cold-open'
$version = Kernel-Post '/api/system/version' @{}
if ($version -cne $ExpectedVersion) { throw "Expected SiYuan $ExpectedVersion, found $version" }
if ($DocId -eq "") {
  $DocId = Kernel-Post '/api/filetree/createDocWithMd' @{
    notebook = $Notebook; path = "/$fixtureTag-$([guid]::NewGuid().ToString('N').Substring(0,8))"; markdown = $fixture
  }
  if ($DocId -notmatch $idPattern) { throw "Unexpected created document ID" }
  Assert-FixtureRoot $DocId -WaitForIndex
  $blocks = @(Get-FixtureBlocks $DocId)
  if ($blocks.Count -ne 5) { throw "Invalid fixture structure ($DocId)" }
  [void](Kernel-Post '/api/attr/setBlockAttrs' @{id = $DocId; attrs = @{'custom-e1-01-fixture' = $fixtureTag}})
  foreach ($item in $blocks) {
    [void](Kernel-Post '/api/attr/setBlockAttrs' @{id = $item.id; attrs = @{'custom-e1-01-fixture' = $item.id}})
  }
}
Assert-FixtureRoot $DocId
$before = Snapshot-Fixture $DocId
if ($before.attrs.'custom-e1-01-fixture' -ne $fixtureTag -or $before.blocks.Count -ne 5 -or
    @($before.blocks | Where-Object {$_.attrs.'custom-e1-01-fixture' -ne $_.id}).Count -ne 0) {
  throw "Fixture sentinel or expected document shape is missing ($DocId)"
}

$sha = [ordered]@{'index.js' = Get-ArtifactHash 'index.js'; 'typst-worker.mjs' = Get-ArtifactHash 'typst-worker.mjs'}
$target = Invoke-RestMethod -Uri "$debugOrigin/json/new?about:blank" -Method Put -TimeoutSec 10
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$buffer = New-Object byte[] 16384
$script:callId = 0
function Call-Cdp([string]$Method, [hashtable]$Params) {
  $script:callId++
  $id = $script:callId
  $bytes = $utf8.GetBytes((@{id=$id;method=$Method;params=$Params} | ConvertTo-Json -Compress -Depth 8))
  $deadline = New-Object System.Threading.CancellationTokenSource 10000
  try {
    $ws.SendAsync((New-Object System.ArraySegment[byte] -ArgumentList @(,$bytes)), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $deadline.Token).GetAwaiter().GetResult() | Out-Null
    do {
      $stream = New-Object System.IO.MemoryStream
      try {
        do {
          $r = $ws.ReceiveAsync((New-Object System.ArraySegment[byte] -ArgumentList @(,$buffer)), $deadline.Token).GetAwaiter().GetResult()
          if ($r.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Close) { throw 'CDP socket closed' }
          $stream.Write($buffer, 0, $r.Count)
        } until ($r.EndOfMessage)
        $msg = $utf8.GetString($stream.ToArray()) | ConvertFrom-Json
      } finally { $stream.Dispose() }
    } until ($msg.id -eq $id)
    if ($msg.error -or $msg.result.exceptionDetails) { throw "CDP request returned an error: $Method $($msg.result.exceptionDetails.exception.description)" }
    return $msg.result
  } finally { $deadline.Dispose() }
}

try {
  $socketUri = [uri]$target.webSocketDebuggerUrl
  if ($target.type -ne 'page' -or $socketUri.Host -ne '127.0.0.1' -or $socketUri.Port -ne $DebugPort) { throw 'Unexpected fresh CDP target' }
  $ws.ConnectAsync($socketUri, [System.Threading.CancellationToken]::None).GetAwaiter().GetResult() | Out-Null
  [void](Call-Cdp 'Network.enable' @{})
  [void](Call-Cdp 'Network.setCacheDisabled' @{cacheDisabled=$true})
  $nav = Call-Cdp 'Page.navigate' @{url="$origin/?id=$DocId"}
  if ($nav.errorText) { throw "Fixture navigation failed: $($nav.errorText)" }
  $probe = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'probe-e1-01-formats.js'), $utf8).Trim()
  $argsJson = @{origin=$origin;docId=$DocId} | ConvertTo-Json -Compress
  $started = [Diagnostics.Stopwatch]::StartNew()
  $state = $null
  do {
    Start-Sleep -Milliseconds 300
    $rv = Call-Cdp 'Runtime.evaluate' @{expression="($probe)($argsJson)";awaitPromise=$true;returnByValue=$true}
    if ($rv.result.value) { $state = $rv.result.value | ConvertFrom-Json }
    if ($state -and $state.math.Count -eq 6 -and @($state.math | Where-Object { $_.claimed -and $_.width -gt 0 }).Count -eq 5 -and $state.math[0].katex) { break }
  } while ($started.ElapsedMilliseconds -lt 45000)

  $checks = New-Object 'System.Collections.Generic.List[string]'
  if (-not $state) { $checks.Add('missing matching editor root') }
  if ($state.mode -ne 'katex-first') { $checks.Add('fixture requires katex-first; gate never changes global settings') }
  $expected = @(
    @{ display='inline'; source='c+d'; engine='katex' },
    @{ display='inline'; source='\t{ a+b }'; engine='typst' },
    @{ display='block'; source='\t{ a+b }'; engine='typst'; layout='measured' },
    @{ display='block'; source='\t{ mat(1,2;3,4) }'; engine='typst'; layout='measured' },
    @{ display='block'; source='\traw{ #rect(width: 19pt, height: 7pt, fill: red, stroke: none) }'; engine='typst'; layout='skipped' },
    @{ display='block'; source=('\t{ "' + $cjk + '" }'); engine='typst'; layout='measured' }
  )
  if (@($state.math).Count -ne $expected.Count) { $checks.Add('unexpected formula count') }
  for ($i = 0; $i -lt $expected.Count -and $i -lt @($state.math).Count; $i++) {
    $actual = $state.math[$i]; $want = $expected[$i]
    if ($actual.id -notin $before.blocks.id -or $actual.display -ne $want.display -or $actual.source -cne $want.source) { $checks.Add("$i source, kind or ID mismatch") }
    if ($want.engine -eq 'katex') {
      if (-not $actual.katex -or $actual.claimed -or $actual.previews -ne 0) { $checks.Add("$i expected only native KaTeX") }
    } elseif (-not $actual.claimed -or $actual.katex -or $actual.previews -ne 1 -or $actual.diagnostic -or $actual.width -le 0 -or $actual.height -le 0 -or
        ($want.layout -and $actual.layout -ne $want.layout)) { $checks.Add("$i expected a single successful Typst SVG") }
  }
  $glyphs = if (@($state.math).Count -eq 6) { $state.math[5].glyphs } else { @() }
  if (@($glyphs).Count -ne 3 -or @($glyphs | Where-Object { $_.inkWidth -gt 0 -and $_.inkHeight -gt 0 -and $_.pathSha256 } | Select-Object -ExpandProperty pathSha256 -Unique).Count -ne 3) {
    $checks.Add('expected nonempty distinct path definitions for ASCII and both CJK glyphs')
  }
  $after = Snapshot-Fixture $DocId
  $matches = ($before | ConvertTo-Json -Compress -Depth 9) -ceq ($after | ConvertTo-Json -Compress -Depth 9)
  if (-not $matches) { $checks.Add('kernel Kramdown, IDs, or attrs changed after rendering') }
  $afterSha = [ordered]@{'index.js' = Get-ArtifactHash 'index.js'; 'typst-worker.mjs' = Get-ArtifactHash 'typst-worker.mjs'}
  if ($sha.'index.js' -cne $afterSha.'index.js' -or $sha.'typst-worker.mjs' -cne $afterSha.'typst-worker.mjs') { $checks.Add('served artifacts changed during the gate') }
  $report = [ordered]@{ version=$version; date=(Get-Date).ToString('o'); docId=$DocId; host='stock-web'; cacheDisabled=$true; manualRescan=$false;
    sha256=$sha; before=$before; after=$after; snapshotsMatch=$matches; rendered=$state; failures=@($checks.ToArray()) }
  [IO.File]::WriteAllText($OutFile, ($report | ConvertTo-Json -Depth 12), $utf8)
  if ($checks.Count) { throw "Fixture assertions failed: $([string]::Join('; ', $checks)) ($DocId)" }
  Write-Output "E1-01 stock Web formats PASS: $DocId"
} finally {
  $ws.Dispose()
  if ($target.id) { try { Invoke-RestMethod -Uri "$debugOrigin/json/close/$($target.id)" -TimeoutSec 5 | Out-Null } catch { Write-Warning 'Fixture tab did not close' } }
}
