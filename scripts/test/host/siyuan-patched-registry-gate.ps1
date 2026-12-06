# Scoped E1-01 acceptance against the frozen patched 3.8.10 Web host.
# PowerShell 7 / Windows. Owns fresh loopback kernel/browser processes and the optional E1-04 proxy.
# E1-05 opt-in: -CheckDiagnosticWorkflow -RunRoot <new direct child of repo tmp> -OutFile <new JSON path>
# E1-06 opt-in: -CheckPatchedSurfaces -RunRoot <new tmp/e106-patched-*> -OutFile <new tmp/e106-patched-*.json>
# E1-07 opt-in: -CheckDocumentExport -ArtifactRoot <tmp/e107-patched-candidate-*> -ExpectedPatchedZipSha256 <sha256>
# E1-08 old surface replay: -CheckPatchedSurfaces -ExactE108Root <same new e108 paths>
# E1-08 opt-in: -CheckPatchedTabs -RunRoot <new tmp/e108-patched-*> -OutFile <new tmp/e108-patched-*.json>
# E1-08 unique opt-in: -CheckDocumentExport -UniqueDocumentExport with fresh tmp/e108-native-unique-* paths.
# E1-08 docs-stage replay: -ExactE108DocCandidate fixes the candidate path and hashes; use new tmp/e108-*-doc-* paths.
# E2-01: -CheckDocumentModeNative -ArtifactRoot <tmp/e201-r164/candidate-*> -ExpectedPatchedZipSha256 <sha256> -ExpectedDocumentModeEntrySha256 <sha256>
# -LargeDocumentExport switches to 3,003 formula positions and performs one controlled write in the owned fixture only.
# Uses the already-built package.zip/dist candidate. See the per-check section and fixture in the JSON report.
param(
  [Parameter(Mandatory=$true)][string]$RunRoot,
  [Parameter(Mandatory=$true)][string]$OutFile,
  [int]$Port = 38173,
  [int]$DebugPort = 39223,
  [string]$ChromeExe = 'C:\Program Files\Google\Chrome\Application\chrome.exe',
  [switch]$CheckPresetRefresh,
  [switch]$CheckExportAging,
  [switch]$CheckAssetPrefix,
  [int]$ProxyPort = 38204,
  [string]$NodeExe = 'node.exe',
  [switch]$CheckDiagnosticWorkflow,
  [switch]$CheckPatchedSurfaces,
  [switch]$CheckDocumentExport,
  [switch]$CheckPatchedTabs,
  [switch]$CheckDocumentModeNative,
  [switch]$CheckDocumentModeReopen,
  [ValidatePattern('^(?:|[0-9a-f]{64})$')][string]$ExpectedDocumentModeEntrySha256 = '',
  [switch]$ExactE108Root,
  [switch]$ExactE108DocCandidate,
  [switch]$LargeDocumentExport,
  [switch]$UniqueDocumentExport,
  [ValidatePattern('^(?:|[0-9a-f]{64})$')][string]$ExpectedPatchedZipSha256 = '',
  [string]$ArtifactRoot = ''
)
$ErrorActionPreference = 'Stop'
if (@($CheckPresetRefresh, $CheckExportAging, $CheckAssetPrefix, $CheckDiagnosticWorkflow, $CheckPatchedSurfaces, $CheckDocumentExport, $CheckPatchedTabs, $CheckDocumentModeNative | Where-Object { $_ }).Count -gt 1) {
  throw 'The optional registry checks are mutually exclusive'
}
if ($LargeDocumentExport -and -not $CheckDocumentExport) { throw 'LargeDocumentExport requires CheckDocumentExport' }
if ($CheckDocumentModeReopen -and -not $CheckDocumentModeNative) { throw 'CheckDocumentModeReopen requires CheckDocumentModeNative' }
if ($UniqueDocumentExport -and (-not $CheckDocumentExport -or $LargeDocumentExport)) { throw 'UniqueDocumentExport requires CheckDocumentExport without LargeDocumentExport' }
if ($PSVersionTable.PSVersion.Major -lt 7 -or -not $IsWindows) { throw 'Use Windows PowerShell 7 (pwsh)' }
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
$realTmp = (Resolve-Path (Join-Path $repo 'tmp')).Path
$stagedPatchedCandidate = $CheckPatchedSurfaces -and $ArtifactRoot -ne ''
$stagedExportCandidate = $CheckDocumentExport -and $ArtifactRoot -ne ''
if (($ExpectedPatchedZipSha256 -ne '') -ne ($stagedPatchedCandidate -or $stagedExportCandidate -or $CheckDocumentModeNative) -or
    ($CheckDocumentExport -and -not $stagedExportCandidate -and -not $UniqueDocumentExport)) {
  throw 'A staged E1-06 or E1-07 ArtifactRoot requires an explicit ExpectedPatchedZipSha256, and E1-07 requires both'
}
if (($ExpectedDocumentModeEntrySha256 -ne '') -ne [bool]$CheckDocumentModeNative -or ($CheckDocumentModeNative -and $ArtifactRoot -eq '')) { throw 'E2-01 native mode requires stage path and explicit ZIP + entry digests' }
if ($ExactE108Root -and -not $CheckPatchedSurfaces) { throw 'ExactE108Root requires CheckPatchedSurfaces' }
if ($ExactE108DocCandidate -and ($ArtifactRoot -ne '' -or $ExpectedPatchedZipSha256 -ne '' -or $ExactE108Root -or
    -not ($CheckPatchedTabs -or $UniqueDocumentExport -or $CheckPatchedSurfaces -or $CheckDiagnosticWorkflow -or $CheckExportAging -or $CheckPresetRefresh))) {
  throw 'ExactE108DocCandidate requires a supported E1-08 replay and accepts no other artifact selector'
}
if (($CheckPatchedTabs -or $ExactE108Root -or $UniqueDocumentExport) -and $ArtifactRoot -ne '') { throw 'E1-08 runs only the pinned root package' }
$extendedPatchedSurfaces = $stagedPatchedCandidate -or $ExactE108Root -or $ExactE108DocCandidate
if ($ExactE108DocCandidate) {
  $ArtifactRoot = Join-Path $realTmp 'e108-ci-r163-doc-candidate'
  if ((Get-Item -LiteralPath $realTmp -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw 'E1-08 docs candidate may not use a reparse-point tmp parent'
  }
  foreach ($relative in @('.','dist','dist/wasm','package.zip','dist/index.js','dist/typst-worker.mjs','dist/wasm/typst_ts_web_compiler_bg.wasm')) {
    $path = if ($relative -ceq '.') { $ArtifactRoot } else { Join-Path $ArtifactRoot $relative }
    $item = Get-Item -LiteralPath $path -Force
    $directory = $relative -cin @('.','dist','dist/wasm')
    if ($item.PSIsContainer -ne $directory -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      throw "Invalid or reparse-point E1-08 docs candidate path: $relative"
    }
  }
} elseif ($CheckDocumentModeNative) {
  $stage = Join-Path $realTmp 'e201-r164'
  $ArtifactRoot = [IO.Path]::GetFullPath($ArtifactRoot)
  if ((Split-Path -Parent $ArtifactRoot) -ine $stage -or (Split-Path -Leaf $ArtifactRoot) -cnotmatch '^candidate-[a-z0-9-]+$') {
    throw 'E2-01 artifacts must be an explicit direct tmp/e201-r164/candidate-* stage'
  }
  foreach ($path in @($realTmp,$stage,$ArtifactRoot,(Join-Path $ArtifactRoot 'dist'),(Join-Path $ArtifactRoot 'dist/wasm'),
      (Join-Path $ArtifactRoot 'package.zip'),(Join-Path $ArtifactRoot 'dist/index.js'),(Join-Path $ArtifactRoot 'dist/typst-worker.mjs'),
      (Join-Path $ArtifactRoot 'dist/wasm/typst_ts_web_compiler_bg.wasm'))) {
    if ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'E2-01 candidate cannot use a reparse point' }
  }
} elseif ($ArtifactRoot -eq '') { $ArtifactRoot = $repo }
else {
  $ArtifactRoot = [IO.Path]::GetFullPath($ArtifactRoot)
  $artifactItem = Get-Item -LiteralPath $ArtifactRoot
  $artifactPattern = if ($stagedExportCandidate) { 'e107-patched-candidate-*' } elseif ($stagedPatchedCandidate) { 'e106-patched-mode-candidate-*' } else { 'e105-plugin-candidate-*' }
  if ((Split-Path -Parent $ArtifactRoot) -ine $realTmp -or $artifactItem.Name -cnotlike $artifactPattern -or
      -not $artifactItem.PSIsContainer -or ($artifactItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw "ArtifactRoot must be an existing direct $artifactPattern directory under repository tmp"
  }
  if ($stagedExportCandidate) {
    foreach ($relative in @('package.zip','dist','dist/index.js','dist/typst-worker.mjs','dist/wasm','dist/wasm/typst_ts_web_compiler_bg.wasm')) {
      if ((Get-Item -LiteralPath (Join-Path $ArtifactRoot $relative) -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "E1-07 candidate may not use reparse points: $relative"
      }
    }
  }
}
$RunRoot = [IO.Path]::GetFullPath($RunRoot)
if ((Split-Path -Parent $RunRoot) -ine $realTmp -or (Test-Path -LiteralPath $RunRoot)) { throw 'RunRoot must be a new direct child of repository tmp' }
if ($CheckPatchedSurfaces -and -not ($ExactE108Root -or $ExactE108DocCandidate)) {
  $OutFile = [IO.Path]::GetFullPath($OutFile)
  if ((Split-Path -Leaf $RunRoot) -cnotlike 'e106-patched-*' -or (Split-Path -Parent $OutFile) -ine $realTmp -or
      (Split-Path -Leaf $OutFile) -cnotlike 'e106-patched-*.json') { throw 'E1-06 run and evidence must stay in fresh tmp/e106-patched-* paths' }
}
if ($CheckDocumentExport -and -not $UniqueDocumentExport) {
  $OutFile = [IO.Path]::GetFullPath($OutFile)
  $runLeaf = Split-Path -Leaf $RunRoot
  if ($runLeaf -cnotmatch '^e107-patched-[a-zA-Z0-9_-]+$' -or $runLeaf -clike 'e107-patched-candidate-*' -or
      (Split-Path -Parent $OutFile) -ine $realTmp -or (Split-Path -Leaf $OutFile) -cnotmatch '^e107-patched-[a-zA-Z0-9_-]+\.json$') {
    throw 'E1-07 run and evidence must stay in fresh tmp/e107-patched-* paths'
  }
  if ($LargeDocumentExport -and ($runLeaf -cnotlike 'e107-patched-large-*' -or (Split-Path -Leaf $OutFile) -cnotlike 'e107-patched-large-*.json')) {
    throw 'Large E1-07 run and evidence must stay in fresh tmp/e107-patched-large-* paths'
  }
}
if ($CheckPatchedTabs -or $ExactE108Root) {
  $OutFile = [IO.Path]::GetFullPath($OutFile)
  if ((Split-Path -Leaf $RunRoot) -cnotmatch '^e108-patched-[\w-]+$' -or (Split-Path -Parent $OutFile) -ine $realTmp -or
      (Split-Path -Leaf $OutFile) -cnotmatch '^e108-patched-[\w-]+\.json$') { throw 'E1-08 run and evidence must stay in fresh tmp/e108-patched-* paths' }
}
if ($UniqueDocumentExport) {
  $OutFile = [IO.Path]::GetFullPath($OutFile)
  if ((Split-Path -Leaf $RunRoot) -cnotmatch '^e108-native-unique-[\w-]+$' -or (Split-Path -Parent $OutFile) -ine $realTmp -or
      (Split-Path -Leaf $OutFile) -cnotmatch '^e108-native-unique-[\w-]+\.json$') { throw 'Unique native export needs fresh tmp/e108-native-unique-* paths' }
}
if ($ExactE108DocCandidate) {
  $OutFile = [IO.Path]::GetFullPath($OutFile)
  $requiredPrefix = if ($UniqueDocumentExport) { 'e108-native-unique-doc-' } else { 'e108-patched-doc-' }
  $leafPattern = '^' + $requiredPrefix + '[a-zA-Z0-9_-]+'
  if ((Split-Path -Leaf $RunRoot) -cnotmatch ($leafPattern + '$') -or (Split-Path -Parent $OutFile) -ine $realTmp -or
      (Split-Path -Leaf $OutFile) -cnotmatch ($leafPattern + '\.json$')) { throw 'E1-08 docs replay requires fresh docs-candidate-specific fixture and evidence paths' }
}
if ($CheckDocumentModeNative) {
  $OutFile = [IO.Path]::GetFullPath($OutFile)
  if ((Split-Path -Leaf $RunRoot) -cnotmatch '^e201-patched-[\w-]+$' -or (Split-Path -Parent $OutFile) -ine $realTmp -or
      (Split-Path -Leaf $OutFile) -cnotmatch '^e201-patched-[\w-]+\.json$') { throw 'E2-01 requires fresh tmp/e201-patched-* fixture and evidence paths' }
}
if (Test-Path -LiteralPath $OutFile) { throw 'Refusing to overwrite evidence' }
$ports = @($Port, $DebugPort)
if ($CheckAssetPrefix) { $ports += $ProxyPort }
if (@($ports | Select-Object -Unique).Count -ne $ports.Count) { throw 'Kernel, CDP and optional proxy must use different ports' }
$ports | ForEach-Object {
  if ($_ -lt 1024 -or $_ -gt 65535 -or (Get-NetTCPConnection -LocalPort $_ -State Listen -ErrorAction SilentlyContinue)) { throw "Test port unavailable: $_" }
}
$kernelOrigin = "http://127.0.0.1:$Port"
$origin = if ($CheckAssetPrefix) { "http://127.0.0.1:$ProxyPort" } else { $kernelOrigin }
$debugOrigin = "http://127.0.0.1:$DebugPort"
$utf8 = [Text.UTF8Encoding]::new($false)
$pluginName = 'siyuan-typst-plugin-next'
$candidate = Join-Path $realTmp 'patched-host-20261118'
$app = Join-Path $candidate 'src\app'
$exe = Join-Path $candidate 'app\kernel\SiYuan-Kernel.exe'
$bundleName = 'main.4a708a5ce67bd987b8e1.js'
$bundle = Join-Path $app "stage\build\desktop\$bundleName"
$entryHtml = Join-Path $app 'stage\build\desktop\index.html'
$entryPath = '/stage/build/desktop/'
$assetMetaName = 'siyuan-typst-plugin-asset-prefix'
$assetPrefix = '/tenant/notes'
$pluginRoute = "/plugins/$pluginName/"
$negativeAssets = @('typst-worker.mjs', 'wasm/typst_ts_web_compiler_bg.wasm', 'fonts/InriaSerif-Regular.ttf', 'font-coverage.json', 'font-manifest.json')
$hashes = [ordered]@{
  kernel = (Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant()
  frontend = (Get-FileHash -LiteralPath $bundle).Hash.ToLowerInvariant()
  package = (Get-FileHash -LiteralPath (Join-Path $ArtifactRoot 'package.zip')).Hash.ToLowerInvariant()
  'index.js' = (Get-FileHash -LiteralPath (Join-Path $ArtifactRoot 'dist\index.js')).Hash.ToLowerInvariant()
  'typst-worker.mjs' = (Get-FileHash -LiteralPath (Join-Path $ArtifactRoot 'dist\typst-worker.mjs')).Hash.ToLowerInvariant()
}
$exactE108Zip = '7950af05d5302093f2f9903eae9533936196f6b86a70ad73113ef037201a44c6'
$exactE108DocZip = '0e12a5c4ef7be7fb5145347d617fb4d69d523349bc03232e42f28574d3a58ecc'
$exactE108Entry = '2b63bc2855a97ee2b115f564e0b4b592a2ee1946ab2181be80b84ac539ff5eb1'
$exactE108ModeZip = if ($ExactE108DocCandidate) { $exactE108DocZip } else { $exactE108Zip }
$surfacePackageIdentity = if ($ExactE108Root -or $ExactE108DocCandidate) { $exactE108ModeZip } elseif ($stagedPatchedCandidate) { $ExpectedPatchedZipSha256 } else { '5cd575bc198d790147050bf614e9d8b2bc6d640ab6dcbf9617c7106915de255c' }
if ($CheckPatchedSurfaces -and $hashes.package -cne $surfacePackageIdentity) {
  throw 'E1-06 package does not match its pinned archive hash'
}
if ($CheckDocumentExport -and -not $UniqueDocumentExport -and $hashes.package -cne $ExpectedPatchedZipSha256) {
  throw 'E1-07 package does not match its explicit archive hash'
}
if (($CheckPatchedTabs -or $ExactE108Root -or $UniqueDocumentExport -or $ExactE108DocCandidate) -and
    ($hashes.package -cne $exactE108ModeZip -or $hashes['index.js'] -cne $exactE108Entry)) { throw 'E1-08 pinned candidate identity mismatch' }
if ($CheckDocumentModeNative -and ($hashes.package -cne $ExpectedPatchedZipSha256 -or $hashes['index.js'] -cne $ExpectedDocumentModeEntrySha256)) {
  throw 'E2-01 exact staged archive or entry mismatch'
}
if ($CheckDiagnosticWorkflow -or $CheckPatchedSurfaces -or $CheckDocumentExport -or $CheckPatchedTabs -or $ExactE108DocCandidate -or $CheckDocumentModeNative) {
  $compilerAsset = 'wasm/typst_ts_web_compiler_bg.wasm'
  $hashes[$compilerAsset] = (Get-FileHash -LiteralPath (Join-Path $ArtifactRoot "dist/$compilerAsset")).Hash.ToLowerInvariant()
}
if ($ExactE108DocCandidate -and ($hashes['typst-worker.mjs'] -cne '39a424cff4ab83e2142c87f4033c773fee92c9009ab41edaf91e986bbe047e9f' -or
    $hashes[$compilerAsset] -cne '4c99d98b4dbee8b924811c0ee6acc8dc9e1199881d412c2890eb7fa2ab8b2295')) { throw 'E1-08 docs stage runtime asset mismatch' }
if ($hashes.kernel -ne '879ca314ac2e3c7133c38d86e646664eeda8ff330be91cdb1b9bc9f0f0d0f1f1' -or
    $hashes.frontend -ne '0b4762cf3f54d1f298a497bdb9f659552efa968308094b9835efdd2adaf4c69f') { throw 'Frozen patched host hash mismatch' }

function New-RunDirectory([string]$Name) {
  return (New-Item -ItemType Directory -Path (Join-Path $RunRoot $Name)).FullName
}
function Start-OwnedProcess([string]$File, [string[]]$Arguments, [bool]$RedirectLogs) {
  $start = [Diagnostics.ProcessStartInfo]::new($File)
  $start.WorkingDirectory = $RunRoot
  $start.UseShellExecute = $false
  $start.CreateNoWindow = $true
  $start.RedirectStandardOutput = $RedirectLogs
  $start.RedirectStandardError = $RedirectLogs
  foreach ($arg in $Arguments) { $start.ArgumentList.Add($arg) }
  foreach ($key in @($start.Environment.Keys)) { if ($key -like 'SIYUAN_*') { [void]$start.Environment.Remove($key) } }
  $start.Environment['TEMP'] = $tempDir
  $start.Environment['TMP'] = $tempDir
  if ($CheckAssetPrefix -and $File -ceq $fixtureNode) {
    foreach ($key in @('NODE_OPTIONS','NODE_PATH','NODE_V8_COVERAGE','NODE_EXTRA_CA_CERTS')) { [void]$start.Environment.Remove($key) }
  }
  return [Diagnostics.Process]::Start($start)
}
function Assert-LoopbackListener([int]$PidValue, [int]$ListenPort) {
  $listeners = @(Get-NetTCPConnection -OwningProcess $PidValue -State Listen -ErrorAction SilentlyContinue)
  if (@($listeners | Where-Object { $_.LocalAddress -notin @('127.0.0.1','::1') }).Count) { throw 'Fixture process started a non-loopback listener' }
  return @($listeners | Where-Object { $_.LocalPort -eq $ListenPort -and $_.LocalAddress -eq '127.0.0.1' }).Count -eq 1
}
function Kernel-Request([string]$Path, [hashtable]$Body = $null) {
  if ($null -eq $Body) { Invoke-RestMethod -Uri ($kernelOrigin + $Path) -TimeoutSec 8 -NoProxy } else {
    Invoke-RestMethod -Uri ($kernelOrigin + $Path) -Method Post -ContentType 'application/json; charset=utf-8' -Body ($Body | ConvertTo-Json -Compress -Depth 8) -TimeoutSec 8 -NoProxy
  }
}
function Kernel-Call([string]$Path, [hashtable]$Body = $null) {
  $r = Kernel-Request $Path $Body
  if ($null -eq $r -or $r.code -ne 0) { throw "Kernel API failed: $Path ($($r.code))" }
  return $r.data
}
function Get-MathIDs([string]$Id) {
  return @(Kernel-Call '/api/query/sql' @{stmt="select id, type, box from blocks where root_id = '$Id' and type in ('d','m') order by id"})
}
function Snapshot([string]$Id) {
  return @(Get-MathIDs $Id | ForEach-Object {
    $current = $_
    $attrs = Kernel-Call '/api/attr/getBlockAttrs' @{id=$current.id}
    $kramdown = if ($current.type -eq 'm') { (Kernel-Call '/api/block/getBlockKramdown' @{id=$current.id}).kramdown } else { $null }
    [ordered]@{id=$current.id; kind=$current.type; attrs=$attrs; kramdown=$kramdown}
  })
}
function Byte-Hash([byte[]]$Bytes) {
  return [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($Bytes)).ToLowerInvariant()
}
function Http-Hash([string]$Path) {
  $req = Invoke-WebRequest -Uri ($kernelOrigin + $Path) -TimeoutSec 8 -NoProxy
  return Byte-Hash ($req.RawContentStream.ToArray())
}
function Read-AssetProxyEvidence {
  if (Test-Path -LiteralPath $proxyLog -PathType Leaf) {
    Get-Content -LiteralPath $proxyLog -Encoding utf8 | ForEach-Object { ConvertFrom-Json -AsHashtable $_ }
  }
}
function Invoke-AssetNegativeProbes {
  # Make the denial tests out-of-band, with no redirects and no synthetic positive fetches.
  $handler = [Net.Http.HttpClientHandler]::new()
  $handler.UseProxy = $false
  $handler.AllowAutoRedirect = $false
  $client = [Net.Http.HttpClient]::new($handler)
  $client.Timeout = [TimeSpan]::FromSeconds(8)
  try {
    foreach ($asset in $negativeAssets) {
      $path = "$pluginRoute$asset"
      $request = [Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::Get, "$origin$path")
      try {
        $request.Headers.Add('x-e104-negative-probe', $negativeToken)
        $response = $client.Send($request)
        try {
          $body = $response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
          $detail = [ordered]@{rawPath=$path; status=[int]$response.StatusCode; mime=[string]$response.Content.Headers.ContentType;
            location=$response.Headers.Location; bytes=$body.Length; sha256=(Byte-Hash $body)}
          $report.assetPrefix.negativeProbes += $detail
          if ($detail.status -ne 404 -or $null -ne $detail.location) { throw "Unprefixed asset did not hard-404: $path" }
        } finally { $response.Dispose() }
      } finally { $request.Dispose() }
    }
  } finally { $client.Dispose() }
}
function Get-ExpectedPrefixAssets([string]$Install) {
  $lock = ConvertFrom-Json -AsHashtable ([IO.File]::ReadAllText((Join-Path $ArtifactRoot 'scripts\assets-lock.json'), $utf8))
  $wanted = [ordered]@{}
  foreach ($item in $lock.assets) {
    $mime = switch -Wildcard -CaseSensitive ($item.path) {
      '*.wasm' { '^application/wasm(?:;|$)' }
      # Both frozen kernels may mislabel OTF as an ODF formula template. The
      # SDK reads exact pinned bytes rather than loading the response as a font URL.
      '*.otf' { '^(?:font/otf|application/(?:octet-stream|font-sfnt|x-font-opentype|vnd.ms-opentype|vnd.oasis.opendocument.formula-template))(?:;|$)' }
      '*.ttf' { '^(?:font/ttf|application/(?:octet-stream|font-sfnt|x-font-ttf|x-font-truetype))(?:;|$)' }
      default { throw "Unexpected lock asset extension: $($item.path)" }
    }
    if ($wanted.Contains($item.path)) { throw 'Duplicate runtime asset lock entry' }
    $wanted[$item.path] = @{sha256=$item.sha256; bytes=$item.size; mime=$mime; fetchDest='empty'; required=$true}
  }
  if (-not $wanted.Contains('wasm/typst_ts_web_compiler_bg.wasm') -or -not $wanted.Contains('wasm/typst_ts_renderer_bg.wasm') -or
      @($wanted.Keys | Where-Object { $_ -clike 'fonts/*' }).Count -eq 0) { throw 'Incomplete compiler runtime lock' }
  $wanted['typst-worker.mjs'] = @{sha256=$hashes['typst-worker.mjs']; bytes=(Get-Item -LiteralPath (Join-Path $Install 'typst-worker.mjs')).Length;
    mime='^(?:text|application)/(?:javascript|ecmascript)(?:;|$)'; fetchDest='worker'; required=$true}
  foreach ($name in @('font-coverage.json', 'font-manifest.json')) {
    $distFile = Join-Path $ArtifactRoot "dist\$name"
    $installedFile = Join-Path $Install $name
    $sha = (Get-FileHash -LiteralPath $distFile).Hash.ToLowerInvariant()
    if ((Get-FileHash -LiteralPath $installedFile).Hash.ToLowerInvariant() -cne $sha) { throw "Installed metadata hash mismatch: $name" }
    $wanted[$name] = @{sha256=$sha; bytes=(Get-Item -LiteralPath $installedFile).Length; mime='^application/json(?:;|$)'; fetchDest='empty'; required=($name -ceq 'font-coverage.json')}
  }
  return $wanted
}
function Assert-AssetPrefixEvidence($Evidence, $Wanted) {
  $rows = $Evidence.requests
  $unexpected = @($rows | Where-Object { $_.kind -in @('unexpected-root','prefixed-path-refused','probe-refused') })
  if ($unexpected.Count) { throw "Unexpected fixture asset requests: $($unexpected.rawPath -join ', ')" }
  $negative = @($rows | Where-Object { $_.kind -ceq 'explicit-negative' })
  if ($negative.Count -ne $negativeAssets.Count -or $Evidence.negativeProbes.Count -ne $negativeAssets.Count) { throw 'Missing or repeated explicit negative probes' }
  foreach ($probe in $Evidence.negativeProbes) {
    $seen = @($negative | Where-Object { $_.rawPath -ceq $probe.rawPath })
    if ($seen.Count -ne 1 -or $seen[0].status -ne 404 -or $seen[0].upstreamPath -or $seen[0].location -or
        $seen[0].bytes -ne $probe.bytes -or $seen[0].sha256 -cne $probe.sha256 -or $seen[0].mime -cne $probe.mime -or
        $seen[0].fetchDest -or $seen[0].fetchMode -or $seen[0].fetchSite -or -not $seen[0].complete) {
      throw "Negative probe evidence mismatch: $($probe.rawPath)"
    }
  }
  $entry = @($rows | Where-Object { $_.kind -ceq 'injected-entry' })
  $exactMeta = "<meta name=`"$assetMetaName`" content=`"$assetPrefix`">"
  if ($entry.Count -ne 1 -or $entry[0].rawPath -cne $entryPath -or $entry[0].upstreamPath -cne $entryPath -or
      $entry[0].fetchDest -cne 'document' -or $entry[0].status -ne 200 -or $entry[0].mime -notmatch '^text/html(?:;|$)' -or
      $entry[0].originalSha256 -cne $Evidence.frozenEntrySha256 -or $entry[0].insertedMeta -cne $exactMeta -or
      $entry[0].bytes -ne ($entry[0].originalBytes + $utf8.GetByteCount($exactMeta)) -or -not $entry[0].complete) {
    throw 'Missing exact in-memory meta insertion on the frozen browser entry response'
  }
  if (-not @($rows | Where-Object { $_.kind -ceq 'stock' -and $_.method -ceq 'POST' -and $_.rawPath -ceq '/api/petal/loadPetals' -and $_.upstreamPath -ceq $_.rawPath -and $_.status -eq 200 -and $_.complete }).Count) {
    throw 'No unmodified native CJS load API response through the browser origin'
  }
  if (-not @($rows | Where-Object { $_.kind -ceq 'stock' -and $_.transport -ceq 'websocket' -and $_.rawPath -clike '/ws?*' -and $_.upstreamPath -ceq $_.rawPath -and $_.status -eq 101 -and $_.complete }).Count) {
    throw 'No unmodified native browser WebSocket upgrade'
  }
  $assets = @($rows | Where-Object { $_.kind -ceq 'prefixed-asset' })
  foreach ($asset in $assets) {
    $spec = $Wanted[$asset.asset]
    if (-not $spec -or $asset.method -cne 'GET' -or $asset.rawPath -cne "$assetPrefix$pluginRoute$($asset.asset)" -or
        $asset.upstreamPath -cne "$pluginRoute$($asset.asset)" -or $asset.fetchDest -cne $spec.fetchDest -or $asset.fetchSite -cne 'same-origin' -or
        $asset.status -ne 200 -or $asset.location -or ($asset.contentEncoding -and $asset.contentEncoding -cne 'identity') -or
        $asset.mime -notmatch $spec.mime -or $asset.bytes -ne $spec.bytes -or $asset.sha256 -cne $spec.sha256 -or -not $asset.complete) {
      throw "Incorrect browser asset response or identity: $($asset.rawPath) ($($asset.status), $($asset.mime), $($asset.bytes) bytes)"
    }
  }
  $missing = @($Wanted.Keys | Where-Object { $Wanted[$_].required -and $_ -cnotin $assets.asset })
  if ($missing.Count) { throw "No genuine browser requests for required assets: $($missing -join ', ')" }
  $Evidence.observedAssetCount = @($assets.asset | Select-Object -Unique).Count
  $Evidence.passed = $true
}

function Call-Cdp([string]$Method, [hashtable]$Params, [int]$TimeoutMs = 12000) {
  $script:messageId++
  $id = $script:messageId
  $bytes = $utf8.GetBytes((@{id=$id;method=$Method;params=$Params} | ConvertTo-Json -Compress -Depth 8))
  $deadline = [Threading.CancellationTokenSource]::new($TimeoutMs)
  try {
    $socket.SendAsync([ArraySegment[byte]]::new($bytes), [Net.WebSockets.WebSocketMessageType]::Text, $true, $deadline.Token).GetAwaiter().GetResult() | Out-Null
    do {
      $stream = [IO.MemoryStream]::new()
      try {
        do {
          $r = $socket.ReceiveAsync([ArraySegment[byte]]::new($buffer), $deadline.Token).GetAwaiter().GetResult()
          if ($r.MessageType -eq [Net.WebSockets.WebSocketMessageType]::Close) { throw 'CDP socket closed' }
          $stream.Write($buffer, 0, $r.Count)
        } until ($r.EndOfMessage)
        $msg = ConvertFrom-Json -AsHashtable ($utf8.GetString($stream.ToArray()))
      } finally { $stream.Dispose() }
      if ($msg.method -eq 'Debugger.breakpointResolved') { $resolvedPoints.Add($msg.params) }
      if (($CheckExportAging -or $CheckDiagnosticWorkflow -or $CheckPatchedSurfaces -or $CheckPatchedTabs) -and $msg.method -ceq 'Debugger.scriptParsed' -and $msg.params.url -ceq "plugin:$pluginName") {
        $pluginScripts[$msg.params.scriptId] = $msg.params
      }
      if ($CheckPatchedSurfaces -and $msg.method -ceq 'Network.requestWillBeSent') {
        $url = $msg.params.request.url
        if ($url -match '/(?:plugins/siyuan-typst-plugin-next/|stage/protyle/js/katex/|api/export/preview|api/filetree/getDoc|api/petal/)') {
          $report.patchedSurfaces.requests.Add([ordered]@{phase=$report.patchedSurfaces.phase; url=$url; type=$msg.params.type})
        }
      }
      if ($CheckDocumentModeNative) { Observe-DocumentModeCDP $msg }
      if ($CheckPatchedTabs -and $msg.method -cin @('Target.attachedToTarget','Target.detachedFromTarget','Target.targetInfoChanged')) {
        $report.patchedTabs.targetEvents.Add([ordered]@{method=$msg.method;params=$msg.params})
      }
      if ($CheckDiagnosticWorkflow -and $msg.method -ceq 'Network.requestWillBeSent' -and $msg.params.request.url -clike '*e105-marker*') {
        $report.diagnosticWorkflow.markerRequests += [ordered]@{url=$msg.params.request.url; type=$msg.params.type}
      }
      if ($CheckDocumentExport) {
        $ev = $report.documentExport
        if ($msg.method -cin @('Browser.downloadWillBegin','Browser.downloadProgress')) {
          $ev.downloadEvents.Add([ordered]@{phase=$ev.phase;method=$msg.method;detail=$msg.params})
        }
        if ($msg.method -ceq 'Network.requestWillBeSent' -and $msg.params.request.url.StartsWith("$origin/",[StringComparison]::Ordinal)) {
          $path = ([uri]$msg.params.request.url).AbsolutePath
          if ($path -match '^/(?:api/(?:attr/getBlockAttrs|block/getDocInfo|export/preview|filetree/getDoc|petal/loadPetals)|assets/e107-native-fixture\.png|plugins/siyuan-typst-plugin-next/(?:typst-worker\.mjs|wasm/.+)|stage/protyle/js/katex/.+)$') {
            $body = if ($msg.params.request.postData) { try { ConvertFrom-Json -AsHashtable $msg.params.request.postData } catch { $null } } else { $null }
            $row = [ordered]@{phase=$ev.phase;path=$path;method=$msg.params.request.method;docId=$body.id;type=$msg.params.type;status=$null;mime=$null;ordinal=$ev.requests.Count}
            $ev.requestById[$msg.params.requestId] = $row
            $ev.requests.Add($row)
          }
        }
        if ($msg.method -cin @('Network.responseReceived','Network.loadingFailed')) {
          $row = $ev.requestById[$msg.params.requestId]
          if ($row -and $msg.method -ceq 'Network.responseReceived') { $row.status = $msg.params.response.status; $row.mime = $msg.params.response.mimeType }
          if ($row -and $msg.method -ceq 'Network.loadingFailed') { $row.error = $msg.params.errorText; $row.blockedReason = $msg.params.blockedReason }
        }
      }
      if ($alerts.Count -lt 24) {
        if ($msg.method -eq 'Runtime.exceptionThrown') { $alerts.Add($msg.params.exceptionDetails.exception.description) }
        if ($msg.method -eq 'Runtime.consoleAPICalled' -and $msg.params.type -in @('warning','error')) {
          $alerts.Add(($msg.params.args | ForEach-Object { $_.value ?? $_.description ?? $_.type }) -join ' ')
        }
      }
    } until ($msg.id -eq $id)
    if ($msg.error -or $msg.result.exceptionDetails) { throw "CDP $Method failed: $($msg.error.message) $($msg.result.exceptionDetails.exception.description)" }
    return $msg.result
  } finally { $deadline.Dispose() }
}
function Find-TraceSite([string]$Text, [string]$Pattern) {
  $matches = [regex]::Matches($Text, $Pattern)
  if ($matches.Count -ne 1) { throw "Frozen bundle logpoint is absent or ambiguous: $Pattern" }
  return $matches[0]
}
function Install-RegistryLogpoints {
  # The frozen bundle stores both mathRender and its registry module on this single line.
  # V8 CDP columns and .NET regex indices are both zero-based UTF-16 units.
  $lineNumber = 6585
  $text = [IO.File]::ReadAllLines($bundle, $utf8)[$lineNumber]
  $claim = Find-TraceSite $text 'for\(const ([\w$]+) of [\w$]+\)try\{if\(\1\.renderer\.canRender\(([\w$]+)\)\)(return \1)\}catch'
  $claimRecord = Find-TraceSite $text '(\$\.push\(\{element:X,claim:([\w$]+)\}\))'
  $render = Find-TraceSite $text '\.map\(\(\{element:([\w$]+),claim:([\w$]+)\}\)=>Promise\.resolve\(\)\.then\(\(\)=>\2\.renderer\.render\(\2\.context\)\)\.then\(([\w$]+)=>\{(if\(\3===!1\))throw new Error\("renderer declined"\)'
  $visible = Find-TraceSite $text 'if\(!(w\(([\w$]+),([\w$]+)\))\)throw new Error\("renderer output not visible"\)'
  $katex = Find-TraceSite $text 'let ([\w$]+)=window\.katex\.renderToString\(Lute\.UnEscapeHTMLStr\(([\w$]+)\.getAttribute\("data-content"\)\),\{.{0,350}\}\);([\w$]+\.sanitize)&&'
  $release = Find-TraceSite $text '\(0,n\.[\w$]+\)\(([\w$]+),([\w$]+)\)&&\(console\.warn\("Math renderer failed, fallback to KaTeX:",([\w$]+)\),\(0,n\.[\w$]+\)\(\1\),\1\.removeAttribute\("data-render"\),(([\w$]+)\.push\(\1\))'
  $failed = [regex]::Escape($release.Groups[5].Value)
  $batch = Find-TraceSite $text ('\.then\(\(\)=>' + $failed + '\.length>0\?([\w$]+\(' + $failed + '\)):void 0\)')
  $elem = $render.Groups[1].Value; $hostClaim = $render.Groups[2].Value; $result = $render.Groups[3].Value
  $registryEntry = $claim.Groups[1].Value; $ctx = $claim.Groups[2].Value
  $spec = @(
    @{stage='claim'; group=$claim.Groups[3]; js="$ctx.element,$ctx,$registryEntry.id"},
    @{stage='claim-record'; group=$claimRecord.Groups[1]; js="X,$($claimRecord.Groups[2].Value).context,$($claimRecord.Groups[2].Value).id"},
    @{stage='render-result'; group=$render.Groups[4]; js="$elem,$hostClaim.context,$result"},
    @{stage='visible'; group=$visible.Groups[1]; js="$($visible.Groups[3].Value),$($visible.Groups[2].Value).context"},
    @{stage='release'; group=$release.Groups[4]; js="$($release.Groups[1].Value),$($release.Groups[2].Value).context,{error:$($release.Groups[3].Value).message,aborted:$($release.Groups[2].Value).controller.signal.aborted,claimAbsent:(0,n.tf)($($release.Groups[1].Value))===undefined,unmarked:!$($release.Groups[1].Value).hasAttribute('data-render')}"},
    @{stage='fallback-batch'; group=$batch.Groups[1]; expression="$($release.Groups[5].Value).forEach(n=>globalThis.__e1RegistryLog?.('fallback-batch',n,null))"},
    @{stage='katex-render'; group=$katex.Groups[3]; js="$($katex.Groups[2].Value),null,typeof $($katex.Groups[1].Value)"}
  )
  $urlRegex = '^' + [regex]::Escape("$origin/stage/build/desktop/$bundleName") + '(?:\?.*)?$'
  foreach ($site in $spec) {
    $column = $site.group.Index
    $expr = if ($site.expression) { $site.expression } else { "globalThis.__e1RegistryLog?.('$($site.stage)',$($site.js))" }
    $response = Call-Cdp 'Debugger.setBreakpointByUrl' @{lineNumber=$lineNumber;columnNumber=$column;urlRegex=$urlRegex;condition="($expr,false)"}
    if (-not $response.breakpointId) { throw "Failed to register host logpoint $($site.stage)" }
    [ordered]@{stage=$site.stage; line=$lineNumber; column=$column; breakpointId=$response.breakpointId}
  }
  if ($CheckPatchedSurfaces) {
    # Observe the native frame replacement and switch/registry order; never repair
    # or rerender the node here. The frozen hash pins these four extra sites.
    $lines = [IO.File]::ReadAllLines($bundle, $utf8)
    $frameBefore = Find-TraceSite $lines[6594] '(if\(([\w$]+)\.querySelector\("\.protyle-cursor"\)\))'
    $frameAfter = Find-TraceSite $lines[6599] '(([\w$]+)\.firstElementChild\.innerHTML=`<span></span><span class="protyle-cursor")'
    $switched = Find-TraceSite $lines[2533] '([\w$]+\.emit\("switch-protyle",\{protyle:([\w$]+)\.protyle\}\))'
    $skip = Find-TraceSite $text 'if\(([\w$]+)\.getAttribute\("data-render"\)==="true"\)\{if\(![\w$]+\|\|\(0,([\w$]+\.[\w$]+)\)\(\1\)\|\|.{1,90}?\)(return);\1\.removeAttribute\("data-render"\)'
    $beforeNode = $frameBefore.Groups[2].Value; $afterNode = $frameAfter.Groups[2].Value
    $switchProtyle = $switched.Groups[2].Value; $skipNode = $skip.Groups[1].Value; $getClaim = $skip.Groups[2].Value
    $extra = @(
      @{stage='native-frame-before';line=6594;group=$frameBefore.Groups[1];expr="$beforeNode.getAttribute('data-subtype')==='math'&&globalThis.__e1RegistryLog?.('native-frame-before',$beforeNode,null,globalThis.__e106Patched.frameState($beforeNode))"},
      @{stage='native-frame-reset';line=6599;group=$frameAfter.Groups[1];expr="globalThis.__e1RegistryLog?.('native-frame-reset',$afterNode,null,globalThis.__e106Patched.frameState($afterNode))"},
      @{stage='native-switch-protyle';line=2533;group=$switched.Groups[1];expr="globalThis.__e106Patched?.tabSwitch($switchProtyle.protyle.wysiwyg.element)"},
      @{stage='native-registry-skip';line=$lineNumber;group=$skip.Groups[3];expr="globalThis.__e1RegistryLog?.('native-registry-skip',$skipNode,null,{hostOwner:(0,$getClaim)($skipNode)?.id??null,...globalThis.__e106Patched.frameState($skipNode)})"}
    )
    foreach ($site in $extra) {
      $column = $site.group.Index
      $response = Call-Cdp 'Debugger.setBreakpointByUrl' @{lineNumber=$site.line;columnNumber=$column;urlRegex=$urlRegex;condition="($($site.expr),false)"}
      if (-not $response.breakpointId) { throw "Could not register frozen logpoint $($site.stage)" }
      [ordered]@{stage=$site.stage; line=$site.line; column=$column; breakpointId=$response.breakpointId}
    }
  }
}
function Invoke-PresetRefresh([string]$Doc, [string]$IdsJson, $Baseline) {
  $evidence = $report.presetRefresh
  $target = $Baseline.snapshot.math[0]
  $expected = ConvertTo-Json -Compress -InputObject @{id=$target.id;node=$target.node;source=$target.source;traceLength=$Baseline.snapshot.trace.Count}
  $argsJs = "'$origin','$Doc',$IdsJson"
  $save = Call-Cdp 'Runtime.evaluate' @{expression="window.__e1RegistryPresetProbe.save($argsJs,$expected)";awaitPromise=$true;returnByValue=$true}
  $evidence.save = $save.result.value
  if ($evidence.save.result.ok -ne $true -or $evidence.save.after.preamble -cne $evidence.save.preamble) {
    throw 'Real fixture preset save did not apply the expected preamble'
  }
  $before = $evidence.save.baseline
  $baselineClaim = @($Baseline.snapshot.trace | Where-Object { $_.id -eq $before.id -and $_.node -eq $before.node -and $_.stage -eq 'claim' })[-1]
  $clock = [Diagnostics.Stopwatch]::StartNew()
  $settled = $null
  do {
    Start-Sleep -Milliseconds 250
    $rv = Call-Cdp 'Runtime.evaluate' @{expression="window.__e1RegistryPresetProbe.observe($argsJs)";returnByValue=$true}
    $s = $rv.result.value
    $evidence.after = $s
    if (-not $s) { throw 'Preset refresh lost the fixture browser context' }
    if ($s.trace.Count -ge 256) { throw 'Registry trace reached its capture cap during preset refresh' }
    # The global preamble can also make the failed frac retry. Record its events
    # in the full snapshot, but only demand a one-claim refresh for a+b.
    $trace = @($s.trace | Select-Object -Skip $evidence.save.traceStart | Where-Object { $_.id -eq $before.id })
    $evidence.targetTrace = $trace
    $claims = @($trace | Where-Object { $_.stage -eq 'claim' })
    if ($claims.Count -gt 1) { throw 'Preset save triggered more than one native claim for the successful formula' }
    if (@($trace | Where-Object { $_.node -ne $before.node }).Count) { throw 'Preset refresh replaced the original successful formula node' }
    if ($claims.Count -eq 1) {
      $claim = $claims[0]
      if ($null -eq $claim.call -or $claim.call -eq $baselineClaim.call -or $claim.detail -cne "$pluginName/$pluginName") {
        throw 'Preset refresh did not select the renderer in a new native claim context'
      }
      $steps = @($trace | Where-Object { $_.call -eq $claim.call })
      $row = @($s.math | Where-Object { $_.id -eq $before.id -and $_.node -eq $before.node -and $_.source -ceq $before.source })
      if ($s.matchingRoots -eq 1 -and $s.mode -ceq 'typst-first' -and $s.math.Count -eq 2 -and $row.Count -eq 1 -and
          ($steps.stage -join ',') -ceq 'claim,claim-record,render-result,visible' -and
          $steps[1].detail -ceq $claim.detail -and $steps[2].detail -is [bool] -and $steps[2].detail -eq $true -and
          $row[0].claimed -and $row[0].previews -eq 1 -and $row[0].svgVisible -and -not $row[0].katex -and
          $row[0].renderKey -and $row[0].renderKey -cne $before.renderKey -and
          $row[0].width -gt ($before.width + 1) -and $row[0].visibleWidth -gt ($before.visibleWidth + 1)) {
        if ($null -eq $settled) { $settled = $clock.ElapsedMilliseconds }
        # Keep observing after the commit to detect a duplicate automatic claim.
        if (($clock.ElapsedMilliseconds - $settled) -ge 1500) { $evidence.passed = $true; return }
        continue
      }
    }
    $settled = $null
  } while ($clock.ElapsedMilliseconds -lt 45000)
  throw 'Preset save did not produce one settled, wider visible SVG with a changed key on the same native registry node'
}

function Install-ExportAgingLogpoint($Evidence) {
  if ($pluginScripts.Count -ne 1) { throw 'Expected exactly one loaded plugin sourceURL for export aging' }
  $script = @($pluginScripts.Values)[0]
  $scriptId = $script.scriptId
  $source = (Call-Cdp 'Debugger.getScriptSource' @{scriptId=$scriptId}).scriptSource
  $index = [IO.File]::ReadAllText((Join-Path $ArtifactRoot 'dist\index.js'), $utf8)
  $wrapper = "(function anonymous(require, module, exports){$index`n})`n//# sourceURL=$($script.url)`n"
  if ($source -cne $wrapper) { throw 'Loaded plugin wrapper differs from the verified dist/index.js' }

  # Match the adapter's request and trackSubscription before binding the next statement.
  $pattern = '\b([\w$]+)=this\.scheduler\.request\(\{consumerId:([\w$]+),revision:([\w$]+)\.revision[^;]+?\}\),([\w$]+)=\1\.jobId,([\w$]+)=\4===null\?void 0:this\.trackSubscription\(\4,[\w$]+\);(let [\w$]+=!1)'
  $sites = [regex]::Matches($source, $pattern)
  if ($sites.Count -ne 1) { throw 'Export aging scheduler SUBMIT site is absent or ambiguous' }
  $site = $sites[0]
  $statement = $site.Groups[6]
  $lines = $source.Substring(0, $statement.Index).Split("`n")
  $location = @{scriptId=$scriptId;lineNumber=($lines.Length - 1);columnNumber=$lines[-1].Length}
  $request = $site.Groups[3].Value
  $job = $site.Groups[4].Value
  $execution = $site.Groups[5].Value
  $condition = "(globalThis.__e103ExportAging?.schedulerSubmit($request.target,$job,$execution`?.waiters,$request.priority??'visible',$request.source),false)"
  $Evidence.schedulerLogpoint = [ordered]@{
    url=$script.url; scriptSha256=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($utf8.GetBytes($source))).ToLowerInvariant()
    condition=$condition; expression=$statement.Value; requestedLocation=$location; actualLocation=$null; breakpointId=$null
  }
  $bound = Call-Cdp 'Debugger.setBreakpoint' @{location=$location;condition=$condition}
  $actual = $bound.actualLocation
  $Evidence.schedulerLogpoint.actualLocation = $actual
  $Evidence.schedulerLogpoint.breakpointId = $bound.breakpointId
  if (-not $bound.breakpointId -or -not $actual -or $actual.scriptId -cne $scriptId -or $actual.lineNumber -ne $location.lineNumber -or
      $actual.columnNumber -lt $location.columnNumber -or $actual.columnNumber -ge ($location.columnNumber + $statement.Length)) {
    throw 'Export aging SUBMIT logpoint did not resolve within the statement after trackSubscription'
  }
}

function Invoke-ExportAging([string]$Doc, [string[]]$BlockIds) {
  $evidence = $report.exportAging
  $arguments = ConvertTo-Json -Compress -InputObject @{origin=$origin;docId=$Doc;fixtureIds=$BlockIds}
  $rv = Call-Cdp 'Runtime.evaluate' @{expression="globalThis.__e103ExportAging.run($arguments)";awaitPromise=$true;returnByValue=$true} 90000
  $evidence.result = $rv.result.value
  if ($evidence.result.passed -isnot [bool] -or $evidence.result.passed -ne $true) {
    throw 'Export aging probe did not return passed=true'
  }
  $evidence.passed = $true
}

function Install-DiagnosticNativeCapture($Evidence = $report.diagnosticWorkflow, [string]$Hook = '__e105Diagnostics') {
  $index = [IO.File]::ReadAllText((Join-Path $ArtifactRoot 'dist\index.js'), $utf8)
  $site = [regex]::Match($index, '\brequire\(["'']siyuan["'']\)')
  if (-not $site.Success) { throw 'Installed CJS does not import the native siyuan module' }
  $prefix = '(function anonymous(require, module, exports){' + $index.Substring(0, $site.Index)
  $lines = $prefix.Split("`n")
  $location = @{lineNumber=($lines.Length - 1); columnNumber=$lines[-1].Length}
  $configured = Call-Cdp 'Debugger.setBreakpointByUrl' ($location + @{url="plugin:$pluginName";
      condition="(globalThis.${Hook}?.captureNative(require),false)"})
  if (-not $configured.breakpointId) { throw 'Could not register the native API capture logpoint' }
  $Evidence.nativeCapture = [ordered]@{requested=$location; breakpointId=$configured.breakpointId; resolved=$null; wrapperVerified=$false}
}

function Confirm-DiagnosticNativeCapture($Evidence = $report.diagnosticWorkflow, [string]$Hook = '__e105Diagnostics') {
  $capture = $Evidence.nativeCapture
  if ($pluginScripts.Count -ne 1) { throw 'Expected one loaded installed plugin wrapper for the native diagnostic probe' }
  $script = @($pluginScripts.Values)[0]
  $source = (Call-Cdp 'Debugger.getScriptSource' @{scriptId=$script.scriptId}).scriptSource
  $index = [IO.File]::ReadAllText((Join-Path $ArtifactRoot 'dist\index.js'), $utf8)
  $wrapper = "(function anonymous(require, module, exports){$index`n})`n//# sourceURL=$($script.url)`n"
  if ($source -cne $wrapper) { throw 'Loaded diagnostic plugin wrapper differs from the verified dist/index.js' }
  $capture.wrapperVerified = $true
  $bound = @($resolvedPoints | Where-Object { $_.breakpointId -ceq $capture.breakpointId -and $_.location.scriptId -ceq $script.scriptId })
  if ($bound.Count -ne 1) { throw 'Diagnostic native API logpoint did not resolve uniquely in the verified plugin wrapper' }
  $capture.resolved = $bound[0].location
  $ready = Call-Cdp 'Runtime.evaluate' @{expression="globalThis.${Hook}?.hasNative()===true";returnByValue=$true}
  if ($ready.result.value -ne $true) { throw 'Could not capture the trusted siyuan.ProtyleMethod.mathRender binding' }
  [void](Call-Cdp 'Debugger.removeBreakpoint' @{breakpointId=$capture.breakpointId})
}

function Invoke-DiagnosticWorkflow([string]$Doc, [string[]]$BlockIds, $Baseline) {
  $evidence = $report.diagnosticWorkflow
  $target = $Baseline.snapshot.math[0]
  $arguments = ConvertTo-Json -Compress -Depth 5 -InputObject @{origin=$origin;docId=$Doc;fixtureIds=$BlockIds;
      expected=@{id=$target.id;node=$target.node;traceLength=$Baseline.snapshot.trace.Count}}
  $rv = Call-Cdp 'Runtime.evaluate' @{expression="globalThis.__e105Diagnostics.run($arguments)";awaitPromise=$true;returnByValue=$true} 75000
  $evidence.result = $rv.result.value
  # Drain any remaining network events and fail if the benign marker was ever requested.
  [void](Call-Cdp 'Runtime.evaluate' @{expression='true';returnByValue=$true})
  if ($evidence.markerRequests.Count) { throw 'Literal diagnostic marker triggered an attempted resource request' }
  if ($evidence.result.passed -isnot [bool] -or $evidence.result.passed -ne $true) {
    throw ('Diagnostic browser probe failed: ' + ($evidence.result.failure ?? 'no explicit passed=true result'))
  }
  $evidence.passed = $true
}

function Browser-Eval([string]$Expression, [switch]$Await) {
  return (Call-Cdp 'Runtime.evaluate' @{expression=$Expression;awaitPromise=[bool]$Await;returnByValue=$true}).result.value
}

function Get-Surfaces([object[]]$Cases, [string]$Engine) {
  $json = ConvertTo-Json -InputObject $Cases -Depth 5 -Compress
  return Browser-Eval "window.__e106Patched?.snapshot('$origin',$json,'$Engine') ?? null"
}

function Wait-Surfaces([string]$Name, [object[]]$Cases, [string]$Engine, [int]$Seconds = 25, [switch]$AllowDomScan) {
  $ev = $report.patchedSurfaces
  $ev.phase = $Name
  if ($AllowDomScan) { $Cases = @($Cases | ForEach-Object { $c = $_.Clone(); $c.allowDomScan = $true; $c }) }
  $watch = [Diagnostics.Stopwatch]::StartNew()
  $streak = 0
  $previousNodes = ''
  do {
    $current = Get-Surfaces $Cases $Engine
    $ev.snapshots[$Name] = $current
    $nodes = $current.rows.candidates.node -join ','
    $streak = if (-not $current.passed) { 0 } elseif ($nodes -cne $previousNodes) { 1 } else { $streak + 1 }
    if ($streak -ge 3) { return $current }
    $previousNodes = $nodes
    Start-Sleep -Milliseconds 200
  } while ($watch.Elapsed.TotalSeconds -lt $Seconds)
  throw "Expected $Engine output was not verified on $Name (see retained snapshot and host trace)"
}

function Open-SurfaceDoc([string]$Id) {
  if ((Browser-Eval "window.openFileByURL('siyuan://blocks/$Id')") -ne $true) { throw "Native openFileByURL rejected fixture document $Id" }
}

function Native-SurfaceInput([string]$Name, [string]$Selector, [switch]$Hover) {
  $json = ConvertTo-Json -InputObject $Selector -Compress
  $watch = [Diagnostics.Stopwatch]::StartNew()
  do {
    $hit = Browser-Eval "window.__e106Patched.target($json)"
    if ($hit.count -eq 1 -and $hit.hit) { break }
    Start-Sleep -Milliseconds 150
  } while ($watch.Elapsed.TotalSeconds -lt 5)
  $report.patchedSurfaces.inputs[$Name] = $hit
  if ($hit.count -ne 1 -or -not $hit.hit) { throw "Native input target $Name missing or obstructed" }
  $coordinates = @{x=$hit.x;y=$hit.y}
  [void](Call-Cdp 'Input.dispatchMouseEvent' ($coordinates + @{type='mouseMoved'}))
  if (-not $Hover) {
    [void](Call-Cdp 'Input.dispatchMouseEvent' ($coordinates + @{type='mousePressed';button='left';buttons=1;clickCount=1}))
    [void](Call-Cdp 'Input.dispatchMouseEvent' ($coordinates + @{type='mouseReleased';button='left';buttons=0;clickCount=1}))
  }
}

function Read-SurfaceSetting([string]$Expected) {
  $data = ConvertFrom-Json -AsHashtable ([IO.File]::ReadAllText((Join-Path $store 'settings.json'), $utf8))
  if ($data.mode -cne $Expected -or $data.fixtureSentinel -cne 'e106-preserve') { throw "Persisted mode or unrelated setting differs after $Expected" }
  return $data
}

function Wait-SurfaceBoot([string]$Mode) {
  $watch = [Diagnostics.Stopwatch]::StartNew()
  do {
    $boot = Browser-Eval '({href:location.href, frontend:document.documentElement?.getAttribute("data-frontend"), open:typeof window.openFileByURL, mode:window.__typstNextRenderMode?.get(), style:!!document.getElementById("siyuan-typst-plugin-next-style"), probe:typeof window.__e106Patched?.snapshot})'
    if ($boot.href -ceq "$origin$entryPath" -and $boot.frontend -ceq 'browser-desktop' -and $boot.open -ceq 'function' -and
        $boot.mode -ceq $Mode -and $boot.style -and $boot.probe -ceq 'function') { return $boot }
    Start-Sleep -Milliseconds 200
  } while ($watch.Elapsed.TotalSeconds -lt 30)
  $report.patchedSurfaces.lastBoot = $boot
  throw "Expected native browser-desktop boot in $Mode"
}

function Invoke-PatchedSurfaces {
  $ev = $report.patchedSurfaces
  $a, $b = $report.fixture.docs
  $ev.phase = 'typst-persisted-startup'
  $probeSource = [IO.File]::ReadAllText($surfaceProbePath, $utf8)
  $ev.documentScriptId = (Call-Cdp 'Page.addScriptToEvaluateOnNewDocument' @{source=$probeSource}).identifier
  if (-not $ev.documentScriptId) { throw 'E1-06 document-start observation script unsupported' }
  if ($extendedPatchedSurfaces) {
    $lateProbe = Join-Path $PSScriptRoot 'probe-e1-06-patched-late-reply.js'
    $ev.lateProbeSha256 = (Get-FileHash -LiteralPath $lateProbe).Hash.ToLowerInvariant()
    $ev.lateProbeScriptId = (Call-Cdp 'Page.addScriptToEvaluateOnNewDocument' @{source=[IO.File]::ReadAllText($lateProbe,$utf8)}).identifier
    if (-not $ev.lateProbeScriptId) { throw 'E1-06 late Worker observation script unsupported' }
  }
  $ev.requestedPoints = @(Install-RegistryLogpoints)
  Install-DiagnosticNativeCapture $ev '__e106Patched'
  try {
    $navigation = Call-Cdp 'Page.navigate' @{url="$origin$entryPath"}
    if ($navigation.errorText) { throw "Fixture navigation failed: $($navigation.errorText)" }
    $ev.startup.typst = Wait-SurfaceBoot 'typst-first'
    Confirm-DiagnosticNativeCapture $ev '__e106Patched'
    $ev.nativeImport = Browser-Eval 'window.__e106Patched.nativeImport()'
    $ev.settings.startup = Read-SurfaceSetting 'typst-first'
    Open-SurfaceDoc $a.id
    $first = Wait-Surfaces 'editor-a-first' $a.cases 'typst'
    $aTab = $first.rows[0].candidates[0].tab
    $ev.tabEntries.a = [ordered]@{id=$aTab;root=$first.rows[0].candidates[0].root}
    if (@($first.rows.candidates.root | Select-Object -Unique).Count -ne 1) { throw 'A surfaces were not in a common native tab root' }
    $ev.resolvedPoints = @($resolvedPoints | Where-Object { $_.breakpointId -cin $ev.requestedPoints.breakpointId })
    if ($ev.requestedPoints.Count -ne @($ev.resolvedPoints.breakpointId | Select-Object -Unique).Count) { throw 'Not all frozen host logpoints resolved' }

    $ev.phase = 'open-editor-b'
    Open-SurfaceDoc $b.id
    $second = Wait-Surfaces 'editor-b-first' $b.cases 'typst'
    $bTab = $second.rows[0].candidates[0].tab
    $ev.tabEntries.b = [ordered]@{id=$bTab;root=$second.rows[0].candidates[0].root}
    if (-not $aTab -or -not $bTab -or $aTab -ceq $bTab -or $ev.tabEntries.a.root -eq $ev.tabEntries.b.root -or
        @($second.tabs | Where-Object { $_.visible -and $_.id -in @($aTab,$bTab) }).Count -ne 2) { throw 'Both genuine editor tabs were not retained' }
    Native-SurfaceInput 'return-to-tab-a' ".layout-tab-bar [data-type='tab-header'][data-id='$aTab']"
    $returned = Wait-Surfaces 'editor-a-return' $a.cases 'typst'
    if ($returned.rows[0].candidates[0].tab -cne $aTab -or $returned.rows[0].candidates[0].root -ne $ev.tabEntries.a.root) { throw 'Returning to A did not select its original editor' }
    Native-SurfaceInput 'return-to-tab-b' ".layout-tab-bar [data-type='tab-header'][data-id='$bTab']"
    $ev.editorAndTabsInitiallyPassed = $true
    try {
      $returnedB = Wait-Surfaces 'editor-b-plain-return' $b.cases 'typst' 6
      if ($returnedB.rows[0].candidates[0].root -ne $ev.tabEntries.b.root) { throw 'Returning to B did not select its original editor' }
      $ev.editorAndTabsPassed = $true
    } catch { $ev.tabReturnFailure = $_.Exception.Message }
    try {
      Native-SurfaceInput 'select-a-for-mode' ".layout-tab-bar [data-type='tab-header'][data-id='$aTab']"
      [void](Wait-Surfaces 'editor-a-before-mode' $a.cases 'typst' 6)
      Invoke-SurfaceModes $a
    } catch { $ev.modeFailure = $_.Exception.Message }
    if ($extendedPatchedSurfaces -and $ev.modeLiveUpPassed) {
      try { Invoke-SurfaceUnload $a } catch { $ev.nativeUnload.failure = $_.Exception.Message }
    }

    # Popover and preview use native UI on A, independently of the mode roundtrip.
    # The additional reload also restores access to A if B was left in a failed state.
    $ev.phase = 'surface-reload'
    if ((Browser-Eval 'window.__typstNextRenderMode.get()') -cne 'typst-first') {
      [void](Browser-Eval "window.__typstNextRenderMode.set('typst-first')" -Await)
    }
    $ev.beforeSurfaceReloadTrace = Browser-Eval 'window.__e106Patched.trace()'
    [void](Call-Cdp 'Page.reload' @{ignoreCache=$true})
    $ev.startup.surfaceReload = Wait-SurfaceBoot 'typst-first'
    $secondTab = $null
    try {
      # Verify the browser's own restored layout BEFORE dispatching any document opens.
      $ev.startup.tabStartupMode = Browser-Eval 'window.siyuan.config.fileTree.tabStartupMode'
      if ($ev.startup.tabStartupMode -ne 0) { throw 'Fixture is not configured for native full layout restoration' }
      $restoredA = Wait-Surfaces 'startup-native-restored-a' $a.cases 'typst' 10 -AllowDomScan
      $restoredATab = $restoredA.rows[0].candidates[0].tab
      $restoredBHeaders = @($restoredA.tabs | Where-Object { $_.visible -and $_.title -ceq $b.cases[0].title })
      if (-not $restoredATab -or $restoredBHeaders.Count -ne 1 -or $restoredBHeaders[0].id -ceq $restoredATab) {
        throw 'Native startup did not restore both synthetic tab headers'
      }
      $secondTab = $restoredBHeaders[0].id
      Native-SurfaceInput 'startup-select-restored-b' ".layout-tab-bar [data-type='tab-header'][data-id='$secondTab']"
      $restoredB = Wait-Surfaces 'startup-native-restored-b' $b.cases 'typst' 8 -AllowDomScan
      if ($restoredB.rows[0].candidates[0].tab -cne $secondTab) { throw 'Reopened B through the wrong restored tab' }
      Native-SurfaceInput 'startup-select-restored-a' ".layout-tab-bar [data-type='tab-header'][data-id='$restoredATab']"
      $surfaceA = Wait-Surfaces 'editor-a-before-popup' $a.cases 'typst' 8 -AllowDomScan
      $ev.startup.tabLayoutRestored = $true
    } catch {
      $ev.startup.layoutRestoreFailure = $_.Exception.Message
      # Preserve independent popup/preview findings even if native restoration fails.
      Open-SurfaceDoc $b.id
      try {
        $surfaceB = Wait-Surfaces 'editor-b-before-popup' $b.cases 'typst' 6 -AllowDomScan
        $secondTab = $surfaceB.rows[0].candidates[0].tab
      } catch { $ev.postReloadBFailure = $_.Exception.Message }
      Open-SurfaceDoc $a.id
      $surfaceA = Wait-Surfaces 'editor-a-before-popup' $a.cases 'typst' -AllowDomScan
    }
    $surfaceTab = $surfaceA.rows[0].candidates[0].tab
    try {
      $ev.phase = 'popup-hover'
      $ev.floatSettings = Browser-Eval '({mode:window.siyuan.config.editor.floatWindowMode,delay:window.siyuan.config.editor.floatWindowDelay})'
      Native-SurfaceInput 'fixture-link-hover' ".layout-tab-container [data-id='$surfaceTab'] [data-href='siyuan://blocks/$($b.cases[0].block)']" -Hover
      $popup = $b.cases[0].Clone()
      $popup.area = 'popup'; $popup.surface = 'popover'; $popup.contextRoot = $b.id
      $shown = Wait-Surfaces 'native-popup' @($popup) 'typst' 8
      $node = $shown.rows[0].candidates[0]
      if (-not $node.root -or $node.root -eq $surfaceA.rows[0].candidates[0].root -or $node.tab) { throw 'Popover did not own a distinct native Protyle' }
      $ev.popup.passed = $true
    } catch { $ev.popup.failure = $_.Exception.Message }

    try {
      $ev.phase = 'preview-menu'
      $more = ".layout-tab-container [data-id='$surfaceTab'] .protyle-breadcrumb button[data-type='more']"
      Native-SurfaceInput 'preview-menu-open' $more
      Native-SurfaceInput 'preview-menu-edit-mode' '.b3-menu [data-id="editMode"]'
      $previewCases = @($a.cases | ForEach-Object {
        $case = $_.Clone()
        $case.area = 'preview'; $case.surface = 'preview'; $case.docMode = 'preview'; $case.tab = $surfaceTab; $case.contextRoot = $a.id
        $case
      })
      $previewTypst = Wait-Surfaces 'native-preview' $previewCases 'typst' 8
      if (@($previewTypst.rows.candidates | Where-Object {$_.output.previewKeyboardEdit}).Count) { throw 'Readonly native preview exposes editor affordances' }
      $previewNodes = $previewTypst.rows.candidates.node -join ','
      $ev.preview.enteredPassed = $true
      $ev.phase = 'preview-live-typst-to-katex'
      [void](Browser-Eval "window.__typstNextRenderMode.set('katex-first')" -Await)
      try {
        $previewKatex = Wait-Surfaces 'preview-live-katex' $previewCases 'katex' 8
        if (($previewKatex.rows.candidates.node -join ',') -cne $previewNodes) { throw 'Mode switch changed native preview node identity' }
        $ev.preview.liveDownPassed = $true
      } finally {
        $ev.phase = 'preview-live-katex-to-typst'
        [void](Browser-Eval "window.__typstNextRenderMode.set('typst-first')" -Await)
      }
      $previewReturn = Wait-Surfaces 'preview-live-typst' $previewCases 'typst' 8
      if (($previewReturn.rows.candidates.node -join ',') -cne $previewNodes -or
          @($previewReturn.rows.candidates | Where-Object {$_.output.previewKeyboardEdit}).Count) { throw 'Preview return changed node identity or exposed edit affordance' }
      $ev.preview.liveUpPassed = $true
      $ev.preview.passed = $true
    } catch { $ev.preview.failure = $_.Exception.Message }
    $previewSnapshot = $ev.snapshots['native-preview']
    $ev.preview.nativeReached = $previewSnapshot.previews -gt 0 -and
      @($ev.requests | Where-Object { $_.phase -cin @('preview-menu','native-preview') -and $_.url -ceq "$origin/api/export/preview" }).Count -gt 0
    $ev.preview.passed = $ev.preview.passed -and $ev.preview.nativeReached
    $ev.preview.visibleKatexOnly = $ev.preview.nativeReached -and @($previewSnapshot.rows.candidates | Where-Object nativeKatex).Count -eq $a.cases.Count
    if ($secondTab) {
      try {
        Native-SurfaceInput 'post-preview-select-tab-b' ".layout-tab-bar [data-type='tab-header'][data-id='$secondTab']"
        [void](Wait-Surfaces 'editor-b-post-preview' $b.cases 'typst' 8 -AllowDomScan)
        $ev.postPreviewEditorPassed = $true
      } catch { $ev.postPreviewFailure = $_.Exception.Message }
    }
  } finally {
    $ev.resolvedPoints = @($resolvedPoints | Where-Object { $_.breakpointId -cin $ev.requestedPoints.breakpointId })
    try { $ev.finalTrace = Browser-Eval 'window.__e106Patched?.trace() ?? null' } catch { $ev.traceCollectionFailure = $_.Exception.Message }
  }
}

function Invoke-SurfaceModes($Document) {
  $ev = $report.patchedSurfaces
  $ev.phase = 'live-typst-to-katex'
  $ev.hostGlobalMathRender = Browser-Eval 'typeof window.Protyle?.mathRender'
  [void](Browser-Eval "window.__typstNextRenderMode.set('katex-first')" -Await)
  $ev.settings.katex = Read-SurfaceSetting 'katex-first'
  try {
    $katexLive = Wait-Surfaces 'editor-a-live-katex' $Document.cases 'katex' 5
    if (($ev.snapshots['editor-a-before-mode'].rows.candidates.node -join ',') -cne ($katexLive.rows.candidates.node -join ',')) {
      throw 'Mode switch did not retain the mounted Typst nodes'
    }
    $ev.modeLiveDownPassed = $true
  } catch { $ev.modeLiveDownFailure = $_.Exception.Message }
  # A live failure must not prevent the separate browser startup/readback proof.
  $ev.preReloadTrace = Browser-Eval 'window.__e106Patched.trace()'
  $ev.phase = 'katex-persisted-startup'
  if ($extendedPatchedSurfaces) {
    $ev.startup.firstNativeCapture = $ev.nativeCapture
    $pluginScripts.Clear()
    Install-DiagnosticNativeCapture $ev '__e106Patched'
  }
  [void](Call-Cdp 'Page.reload' @{ignoreCache=$true})
  $ev.startup.katex = Wait-SurfaceBoot 'katex-first'
  if ($extendedPatchedSurfaces) { Confirm-DiagnosticNativeCapture $ev '__e106Patched' }
  Open-SurfaceDoc $Document.id
  $katex = Wait-Surfaces 'editor-a-reloaded-katex' $Document.cases 'katex' 10
  $ev.reloadedKatexTrace = Browser-Eval 'window.__e106Patched.trace()'
  $cleanPhases = @('katex-persisted-startup', 'editor-a-reloaded-katex')
  $ev.pureKatex.requests = @($ev.requests | Where-Object { $_.phase -cin $cleanPhases })
  $ev.pureKatex.typstRuntimeRequests = @($ev.pureKatex.requests | Where-Object { $_.url -match '/plugins/siyuan-typst-plugin-next/(?:typst-worker\.mjs|wasm/|fonts/)' })
  $ev.pureKatex.typstMetadataRequests = @($ev.pureKatex.requests | Where-Object { $_.url -match '/plugins/siyuan-typst-plugin-next/font-(?:coverage|manifest)\.json' })
  $ev.pureKatex.typstWorkerTargets = @((Call-Cdp 'Target.getTargets' @{}).targetInfos | Where-Object { $_.type -eq 'worker' -and $_.url -clike "$origin$pluginRoute*" })
  $ev.pureKatex.passed = -not (@($ev.reloadedKatexTrace.trace | Where-Object stage -eq 'claim').Count -or $ev.pureKatex.typstRuntimeRequests.Count -or
    $ev.pureKatex.typstWorkerTargets.Count -or -not @($ev.pureKatex.requests | Where-Object url -match '/katex/katex\.min\.js\?').Count)

  # Switching an already-mounted KaTeX document can use the plugin scan path;
  # capture that separately from genuine registry selection on opening a doc.
  $ev.phase = 'live-katex-to-typst'
  [void](Browser-Eval "window.__typstNextRenderMode.set('typst-first')" -Await)
  $ev.settings.roundtrip = Read-SurfaceSetting 'typst-first'
  $typst = Wait-Surfaces 'editor-a-live-typst' $Document.cases 'typst' 10 -AllowDomScan
  if (($katex.rows.candidates.node -join ',') -cne ($typst.rows.candidates.node -join ',')) { throw 'Mode return did not retain all original KaTeX nodes' }
  $ev.modeLiveUpPassed = $true
  $ev.modeRoundtripPassed = $ev.modeLiveDownPassed -eq $true
  $ev.modeReturnRegistryClaims = @($typst.rows.candidates | Where-Object fromRegistry).Count
  $ev.modeReturnRemainingKatex = @($typst.rows.candidates | Where-Object {$_.output.katex}).Count
}

function Invoke-SurfaceUnload($Document) {
  $ev = $report.patchedSurfaces
  $unload = $ev.nativeUnload
  $ev.phase = 'hold-native-worker-result'
  $designated = @($Document.cases | Where-Object { $_.isBlock -and $_.source -ceq 'c+d' })
  if ($designated.Count -ne 1) { throw 'Expected the unique transient block in the fresh fixture' }
  try {
    $unload.transient = Browser-Eval "window.__e106Patched.dispatchTransient('$origin','$($Document.id)','$($designated[0].block)')"
    $waitHeld = [Diagnostics.Stopwatch]::StartNew()
    do {
      $unload.heldTrace = Browser-Eval 'window.__e106LateReply.snapshot()'
      if ($unload.heldTrace.held) { break }
      Start-Sleep -Milliseconds 100
    } while ($waitHeld.Elapsed.TotalSeconds -lt 12)
    $held = $unload.heldTrace.held
    if (-not ($held.trusted -and $held.wasmCompilerReportedSvg -and $held.outcome -ceq 'success' -and $held.viewBox.width -gt 0 -and $held.viewBox.height -gt 0)) {
      throw 'Expected delayed genuine successful Worker SVG before native disable'
    }
    $ev.phase = 'disable-native-plugin'
    # Omit app so the verified fixture kernel broadcasts its real reloadPlugin
    # message to the active browser. Do not call plugin lifecycle methods directly.
    $disabledPetal = Kernel-Call '/api/petal/setPetalEnabled' @{packageName=$pluginName;enabled=$false}
    $unload.disableReply = [ordered]@{name=$disabledPetal.name;enabled=$disabledPetal.enabled}
    if ($unload.disableReply.name -cne $pluginName -or $unload.disableReply.enabled -ne $false) { throw 'Kernel did not disable the fixture plugin' }
    $cases = @($Document.cases | ForEach-Object {
      $case = $_.Clone(); $case.expectDisabled = $true
      if ($case.block -ceq $designated[0].block) { $case.source = $unload.transient.source }
      $case
    })
    $disabled = Wait-Surfaces 'editor-a-disabled-katex' $cases 'katex' 15
    if (-not (Browser-Eval 'window.__e106LateReply.replay()')) { throw 'Trusted original result was not replayed after disable' }
    [void](Wait-Surfaces 'editor-a-disabled-after-old-reply' $cases 'katex' 8)
    $unload.residue = Browser-Eval '({mode:typeof window.__typstNextRenderMode,style:!!document.getElementById("siyuan-typst-plugin-next-style"),marks:document.querySelectorAll("[data-render-typst],[data-typst-preview],[data-typst-katex-fallback]").length})'
    $unload.workerTargets = @((Call-Cdp 'Target.getTargets' @{}).targetInfos | Where-Object { $_.type -eq 'worker' -and $_.url -clike "$origin$pluginRoute*" })
    if ($unload.residue.mode -cne 'undefined' -or $unload.residue.style -or $unload.residue.marks -or $unload.workerTargets.Count) { throw 'Plugin residue was visible after native disable' }
    if (($ev.snapshots['editor-a-live-typst'].rows.candidates.node -join ',') -cne ($disabled.rows.candidates.node -join ',')) { throw 'Disable did not retain mounted A formula nodes' }
    $unload.disabledPassed = $true
  } finally {
    [void](Browser-Eval 'window.__e106Patched.restoreTransient()')
    if ($unload.disableReply) {
      $ev.phase = 'reenable-native-plugin'
      $enabledPetal = Kernel-Call '/api/petal/setPetalEnabled' @{packageName=$pluginName;enabled=$true}
      $unload.enableReply = [ordered]@{name=$enabledPetal.name;enabled=$enabledPetal.enabled}
      if ($unload.enableReply.name -cne $pluginName -or $unload.enableReply.enabled -ne $true) { throw 'Kernel did not reenable the fixture plugin' }
      $unload.reenabledBoot = Wait-SurfaceBoot 'typst-first'
    }
  }
  $beforeReplay = Wait-Surfaces 'editor-a-reenabled-typst' $Document.cases 'typst' 15 -AllowDomScan
  if (-not (Browser-Eval 'window.__e106LateReply.replay()')) { throw 'Trusted original result was not replayed after reenable' }
  $afterReplay = Wait-Surfaces 'editor-a-reenabled-after-old-reply' $Document.cases 'typst' 8 -AllowDomScan
  $beforeOutputs = ConvertTo-Json -InputObject @($beforeReplay.rows.candidates.output) -Depth 10 -Compress
  $afterOutputs = ConvertTo-Json -InputObject @($afterReplay.rows.candidates.output) -Depth 10 -Compress
  if ($beforeOutputs -cne $afterOutputs) { throw 'Trusted late Worker reply changed the reenabled formula output' }
  $unload.lateTrace = Browser-Eval 'window.__e106LateReply.snapshot()'
  $terminations = @($unload.lateTrace.events | Where-Object { $_.kind -ceq 'terminate' -and $_.actor -eq $held.actor -and $_.replyListeners -eq 0 })
  $replays = @($unload.lateTrace.events | Where-Object { $_.kind -ceq 'replay-old-listener' -and $_.tuple -ceq $held.tuple -and $_.trusted })
  if ($terminations.Count -ne 1 -or $replays.Count -ne 2 -or $terminations[0].seq -ge $replays[0].seq) { throw 'Expected retired Worker and two trusted late-result controls' }
  $unload.passed = $true
}

function Get-UniqueFixtureSource([int]$Ordinal) {
  return ('\traw{#rect(width: ' + (10+$Ordinal) + 'pt, height: 7pt, fill: red, stroke: none)}')
}

function Read-UniqueExportStorage($Fixture) {
  $owned = ConvertFrom-Json -AsHashtable -Depth 60 ([IO.File]::ReadAllText($Fixture.syPath,$utf8))
  if ($owned.ID -cne $Fixture.docId -or $owned.Type -cne 'NodeDocument') { throw 'Unexpected unique storage root' }
  $unique = $Fixture.unique
  $inlineCount = $blockCount = $invalidCount = 0
  $ids = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $inlineSources = [Collections.Generic.List[string]]::new()
  $blockSources = [Collections.Generic.List[string]]::new()
  foreach ($block in $owned.Children) {
    if ($block.ID -notmatch '^\d{14}-[a-z0-9]{7}$' -or -not $ids.Add($block.ID)) { throw 'Bad or duplicate native block ID' }
    if ($block.Type -ceq 'NodeParagraph') {
      $marks = @($block.Children | Where-Object { $_.Type -ceq 'NodeTextMark' -and $_.TextMarkType -ceq 'inline-math' })
      if ($marks.Count -and $marks.Count -ne 10) { throw 'Unique inline positions were lost before export' }
      foreach ($mark in $marks) {
        if ($mark.TextMarkInlineMathContent -cne (Get-UniqueFixtureSource $inlineCount)) { throw 'Stored inline source/order differs from seed' }
        $inlineSources.Add($mark.TextMarkInlineMathContent)
        $inlineCount++
      }
    } elseif ($block.Type -ceq 'NodeMathBlock') {
      $content = @($block.Children | Where-Object Type -ceq 'NodeMathBlockContent')
      if ($content.Count -ne 1) { throw 'Missing unique block formula content' }
      if ($content[0].Data -ceq $Fixture.invalid) { $invalidCount++ }
      else {
        if ($content[0].Data -cne (Get-UniqueFixtureSource ($unique.inline + $blockCount))) { throw 'Stored display source/order differs from seed' }
        $blockSources.Add($content[0].Data)
        $blockCount++
      }
    } else { throw "Unexpected stored fixture block type: $($block.Type)" }
  }
  if ($inlineCount -ne $unique.inline -or $blockCount -ne $unique.block -or $invalidCount -ne 1 -or $ids.Count -ne ($unique.prelude+$unique.inline/10+$unique.block+2)) {
    throw "Stored unique native positions differ from seed: $inlineCount inline, $blockCount block, $invalidCount invalid, $($ids.Count) blocks total"
  }
  return [ordered]@{inline=$inlineCount;block=$blockCount;invalid=$invalidCount;nativeBlockIds=$ids.Count;
    inlineSourceSha256=(Byte-Hash ($utf8.GetBytes($inlineSources -join "`n")));blockSourceSha256=(Byte-Hash ($utf8.GetBytes($blockSources -join "`n")))}
}

function New-UniqueExportFixture([string]$Notebook) {
  $title = 'E108-Native-Unique'
  $inline = 1600; $block = 1600; $prelude = 260
  $invalid = '\t{ e108uniqueinvalid( }'
  $assetPath = 'assets/e107-native-fixture.png'
  $assetFile = Join-Path $ws "data/$assetPath"
  [void][IO.Directory]::CreateDirectory((Split-Path -Parent $assetFile))
  $png = [Convert]::FromBase64String('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQmXHxPwAEvgJ9SISVbwAAAABJRU5ErkJggg==')
  [IO.File]::WriteAllBytes($assetFile,$png)
  $pngHash = Byte-Hash $png
  if ((Http-Hash "/$assetPath") -cne $pngHash) { throw 'Native unique fixture PNG readback differs' }
  $md = [Text.StringBuilder]::new()
  # The initial native editor page contains plain text only, so its own renderer
  # cannot prewarm any of the formula corpus before the separate export starts.
  for ($i=0; $i -lt $prelude; $i++) { [void]$md.Append("E108 native prelude $i`n`n") }
  for ($i=0; $i -lt $inline; $i+=10) {
    [void]$md.Append("E108 unique row $i ")
    for ($j=0; $j -lt 10; $j++) { [void]$md.Append('$').Append((Get-UniqueFixtureSource ($i+$j))).Append('$ ') }
    [void]$md.Append("`n`n")
  }
  for ($i=$inline; $i -lt ($inline+$block); $i++) {
    [void]$md.Append('$$').Append("`n").Append((Get-UniqueFixtureSource $i)).Append("`n").Append('$$').Append("`n`n")
  }
  [void]$md.Append('$$').Append("`n$invalid`n").Append('$$').Append("`n`n![Owned PNG]($assetPath)`n")
  $seed = $md.ToString()
  for ($attempt=0; $attempt -lt 10; $attempt++) {
    $created = Kernel-Request '/api/filetree/createDocWithMd' @{notebook=$Notebook;path="/$title";markdown=$seed;withMath=$true}
    if ($created.code -eq 0) { break }
    if ($created.data.reason -ne 'indexUnavailable') { throw "Native unique fixture creation failed: $($created.msg)" }
    Start-Sleep -Milliseconds 800
  }
  if ($created.code -ne 0) { throw 'Native unique fixture path index unavailable' }
  $id = if ($created.data -is [string]) { $created.data } else { $created.data.id }
  if ($id -notmatch '^\d{14}-[a-z0-9]{7}$') { throw 'Bad native unique fixture ID' }
  $sy = Join-Path $ws "data/$Notebook/$id.sy"
  $unique = [ordered]@{inline=$inline;block=$block;count=$inline+$block;invalidControl=1;prelude=$prelude}
  $fixture = [ordered]@{docId=$id;notebook=$Notebook;title=$title;unique=$unique;invalid=$invalid;assetPath=$assetPath;assetFile=$assetFile;
    assetSha256=$pngHash;syPath=$sy;seedMarkdownSha256=(Byte-Hash ($utf8.GetBytes($seed)));hashesMatch=$false}
  $watch = [Diagnostics.Stopwatch]::StartNew()
  do {
    $sql = @(Kernel-Call '/api/query/sql' @{stmt="select type,count(*) as n from blocks where root_id = '$id' and box = '$Notebook' group by type order by type"})
    if (Test-Path -LiteralPath $sy -PathType Leaf) {
      if (($sql.type -join ',') -ceq 'd,m,p' -and $sql[0].n -eq 1 -and $sql[1].n -eq ($block+1) -and $sql[2].n -eq ($prelude+$inline/10+1)) { break }
    }
    Start-Sleep -Milliseconds 300
  } while ($watch.Elapsed.TotalSeconds -lt 35)
  if (($sql.type -join ',') -cne 'd,m,p' -or $sql[0].n -ne 1 -or $sql[1].n -ne ($block+1) -or $sql[2].n -ne ($prelude+$inline/10+1)) { throw 'Kernel SQL did not index the complete native unique fixture' }
  $fixture.indexed = $sql
  $fixture.before = Read-UniqueExportStorage $fixture
  $fixture.beforeSha256 = (Get-FileHash -LiteralPath $sy).Hash.ToLowerInvariant()
  return $fixture
}

function New-DocumentExportFixture([string]$Notebook) {
  if ($UniqueDocumentExport) { return New-UniqueExportFixture $Notebook }
  $title = 'E107-Native-Export'
  $assetPath = 'assets/e107-native-fixture.png'
  $assetFile = Join-Path $ws "data/$assetPath"
  [void][IO.Directory]::CreateDirectory((Split-Path -Parent $assetFile))
  $png = [Convert]::FromBase64String('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQmXHxPwAEvgJ9SISVbwAAAABJRU5ErkJggg==')
  [IO.File]::WriteAllBytes($assetFile,$png)
  if ((Http-Hash "/$assetPath") -cne (Byte-Hash $png)) { throw 'Native fixture did not serve exact owned PNG' }
  $count = 48
  $inline = '\t{ a+b }'
  $block = '\t{ sum_(i=1)^3 i }'
  $invalid = '\t{ e107unknownmath( }'
  $large = $null
  if ($LargeDocumentExport) {
    $title = 'E107-Large-Native-Export'
    $contexts = @(0..99 | ForEach-Object { '\t{ x + ' + (1000 + $_) + ' }' })
    $count = 30
    $inline = $block = $contexts[0]
    $paragraphs = foreach ($i in 0..99) {
      $tex = $contexts[$i]
      $group = ((1..10 | ForEach-Object { '$' + $tex + '$' }) -join ' / ')
      foreach ($j in 0..2) { "E107Context-$i-$j $group" }
    }
    $paragraph = $paragraphs -join "`n`n"
    $large = [ordered]@{contexts=$contexts; positions=($contexts.Count * $count + 3); inlinePositions=($contexts.Count * $count);
      typstContexts=($contexts.Count + 1); paragraphCount=$paragraphs.Count; originalParagraph=$paragraphs[0]; newSource='\t{ x + 9000 }'}
  } else { $paragraph = 'Repeated ' + ((1..$count | ForEach-Object { '$' + $inline + '$' }) -join ' / ') }
  $markdown = $paragraph + "`n`n" + '$$' + "`n$block`n" + '$$' + "`n`n" + '$$' + "`n" + '\frac{1}{2}' + "`n" + '$$' + "`n`n" + '$$' + "`n$invalid`n" + '$$' + "`n`n![Owned PNG]($assetPath)`n"
  $seed = @{notebook=$Notebook;path="/$title";markdown=$markdown;withMath=$true}
  $tries = 0
  do {
    $created = Kernel-Request '/api/filetree/createDocWithMd' $seed
    if ($created.code -eq 0) { break }
    if ($created.data.reason -ne 'indexUnavailable') { throw "Document export fixture creation failed: $($created.code) $($created.msg)" }
    Start-Sleep -Milliseconds 800
  } while (++$tries -lt 10)
  if ($created.code -ne 0) { throw 'Document export path index did not become ready' }
  $id = if ($created.data -is [string]) { $created.data } else { $created.data.id }
  if ($id -notmatch '^\d{14}-[a-z0-9]{7}$') { throw 'Bad document export fixture ID' }
  $watch = [Diagnostics.Stopwatch]::StartNew()
  do {
    $blocks = @(Get-MathIDs $id)
    if ($blocks.Count -eq 4) { break }
    Start-Sleep -Milliseconds 200
  } while ($watch.Elapsed.TotalSeconds -lt 10)
  if ($blocks.Count -ne 4 -or @($blocks | Where-Object box -ne $Notebook).Count) { throw 'Kernel did not index expected export fixture math blocks' }
  if ($large) {
    $watch.Restart()
    do {
      $p = @(Kernel-Call '/api/query/sql' @{stmt="select count(*) as n from blocks where root_id = '$id' and type = 'p' and box = '$Notebook'"})
      if ($p[0].n -eq 1 + $large.paragraphCount) { break }
      Start-Sleep -Milliseconds 200
    } while ($watch.Elapsed.TotalSeconds -lt 10)
    if ($p[0].n -ne (1 + $large.paragraphCount)) { throw 'Native fixture paragraph count differs from large seed' }
    $first = @(Kernel-Call '/api/query/sql' @{stmt="select id from blocks where root_id = '$id' and type = 'p' and box = '$Notebook' and content like 'E107Context-0-0 %'"})
    if ($first.Count -ne 1 -or $first[0].id -notmatch '^\d{14}-[a-z0-9]{7}$') { throw 'Could not resolve unique synthetic first paragraph' }
    $large.editBlock = $first[0].id
  }
  $path = Join-Path $ws "data/$Notebook/$id.sy"
  return [ordered]@{docId=$id; notebook=$Notebook; title=$title; inline=$inline; inlineCount=$count; block=$block; invalid=$invalid;
    assetPath=$assetPath; assetFile=$assetFile; syPath=$path; large=$large; seedMarkdown=$markdown; before=@(Snapshot $id);
    beforeSha256=(Get-FileHash -LiteralPath $path).Hash.ToLowerInvariant(); assetSha256=(Byte-Hash $png); hashesMatch=$false}
}

function Export-Observe {
  $seen = Browser-Eval 'globalThis.__e107Probe.observe()'
  $report.documentExport.ui = $seen
  return $seen
}

function Select-ExportTarget([string]$Kind,[switch]$OnlyInspect) {
  $ev = $report.documentExport
  $watch = [Diagnostics.Stopwatch]::StartNew()
  do {
    $hit = Browser-Eval "globalThis.__e107Probe.target('$Kind','$($report.fixture.docId)')"
    if ($hit.count -eq 1 -and $hit.hit -and -not $hit.disabled) { break }
    Start-Sleep -Milliseconds 120
  } while ($watch.Elapsed.TotalSeconds -lt 6)
  $ev.inputs.Add([ordered]@{phase=$ev.phase; kind=$Kind; target=$hit; inspected=[bool]$OnlyInspect})
  if ($hit.count -ne 1 -or -not $hit.hit -or $hit.disabled) { throw "Native export $Kind target missing, disabled or obstructed in $($ev.phase)" }
  if ($Kind -in @('plugin','portable','compact') -and $hit.menu -cnotin @('app-title-breadcrumb','app-title-protyle')) {
    throw 'Export action not in the stock editor document menu'
  }
  if ($OnlyInspect) { return }
  $xy = @{x=$hit.x;y=$hit.y}
  [void](Call-Cdp 'Input.dispatchMouseEvent' ($xy + @{type='mouseMoved'}))
  if ($Kind -ceq 'plugin') { return }
  [void](Call-Cdp 'Input.dispatchMouseEvent' ($xy + @{type='mousePressed';button='left';buttons=1;clickCount=1}))
  [void](Call-Cdp 'Input.dispatchMouseEvent' ($xy + @{type='mouseReleased';button='left';buttons=0;clickCount=1}))
}

function Wait-ExportDialog([string]$Stage,[int]$Seconds = 55) {
  if ($UniqueDocumentExport -and -not $PSBoundParameters.ContainsKey('Seconds')) { $Seconds = 420 }
  if ($LargeDocumentExport -and -not $PSBoundParameters.ContainsKey('Seconds')) { $Seconds = 240 }
  $clock = [Diagnostics.Stopwatch]::StartNew()
  do {
    $seen = Export-Observe
    if ($Stage -ceq 'closed' -and $seen.live.Count -eq 0) { return }
    if ($seen.live.Count -eq 1) {
      if ($seen.live[0].stage -ceq $Stage) { return $seen.live[0] }
      if ($seen.live[0].stage -ceq 'error') { throw "Export dialog error: $($seen.live[0].status)" }
    }
    Start-Sleep -Milliseconds 150
  } while ($clock.Elapsed.TotalSeconds -lt $Seconds)
  throw "Export dialog did not reach $Stage"
}

function Call-BrowserCdp([string]$Method,[hashtable]$Params) {
  $socket = $browserSocket
  return Call-Cdp $Method $Params
}

function Get-ExportDownload([string]$Name,[string]$RetainedName) {
  $ev = $report.documentExport
  $windowStart = $ev.downloadEvents.Count
  Select-ExportTarget 'download'
  $downloadSeconds = if ($LargeDocumentExport -or $UniqueDocumentExport) { 45 } else { 15 }
  $maxBytes = if ($LargeDocumentExport -or $UniqueDocumentExport) { 64MB } else { 4MB }
  $watch = [Diagnostics.Stopwatch]::StartNew()
  do {
    [void](Call-BrowserCdp 'Browser.getVersion' @{})
    $events = @($ev.downloadEvents | Select-Object -Skip $windowStart)
    $began = @($events | Where-Object method -ceq 'Browser.downloadWillBegin')
    $finished = @($events | Where-Object { $_.method -ceq 'Browser.downloadProgress' -and $_.detail.state -ceq 'completed' })
    if ($began.Count -eq 1 -and $finished.Count -eq 1) { break }
    Start-Sleep -Milliseconds 160
  } while ($watch.Elapsed.TotalSeconds -lt $downloadSeconds)
  $guid = $began[0].detail.guid
  if ($began.Count -ne 1 -or $finished.Count -ne 1 -or $guid -notmatch '^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$' -or
      $finished[0].detail.guid -cne $guid -or $began[0].detail.suggestedFilename -cne $Name -or
      $began[0].detail.frameId -cne $ev.frameId -or $began[0].detail.url -cnotlike "blob:$origin/*") {
    throw "Chrome did not report a unique completed fixture download: $Name"
  }
  $source = Join-Path $downloadDir $guid
  if ($finished[0].detail.filePath -and [IO.Path]::GetFullPath($finished[0].detail.filePath) -ine $source) { throw 'Chrome download destination differs from confined GUID path' }
  $file = Get-Item -LiteralPath $source -Force
  if ($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $file.Length -le 0 -or
      $file.Length -gt $maxBytes -or $file.Length -ne $finished[0].detail.receivedBytes) { throw 'Invalid completed Chrome fixture artifact on disk' }
  $artifact = Join-Path $artifactDir $RetainedName
  [IO.File]::Copy($source,$artifact,$false)
  $ev.artifacts[$RetainedName] = [ordered]@{path=$artifact; guid=$guid; bytes=$file.Length; sha256=(Get-FileHash -LiteralPath $artifact).Hash.ToLowerInvariant()}
  Wait-ExportDialog 'closed' 4
  return $artifact
}

function Inspect-ExportHtml([string]$Html) {
  if (($LargeDocumentExport -or $UniqueDocumentExport) -and $Html.Length -gt 768KB) {
    [void](Browser-Eval 'globalThis.__e107Probe.readArtifactChunk(null)')
    for ($offset=0; $offset -lt $Html.Length; $offset += $length) {
      $length = [Math]::Min(768KB,$Html.Length-$offset)
      if ($offset + $length -lt $Html.Length -and [char]::IsHighSurrogate($Html[$offset + $length - 1])) { $length-- }
      $argument = ConvertTo-Json -InputObject ($Html.Substring($offset,$length)) -Compress -EscapeHandling EscapeNonAscii
      $done = if ($offset + $length -eq $Html.Length) { 'true' } else { 'false' }
      $parsed = Browser-Eval "globalThis.__e107Probe.readArtifactChunk($argument,$done)"
    }
  } else {
    $scriptArgument = ConvertTo-Json -InputObject $Html -Compress -EscapeHandling EscapeNonAscii
    $parsed = Browser-Eval "globalThis.__e107Probe.inspect($scriptArgument)"
  }
  if (-not $parsed.main -or $parsed.title -cne $report.fixture.title -or $parsed.activeNodes -ne 0 -or $parsed.externalAttributes.Count -ne 0 -or
      $parsed.csp -cnotlike "default-src 'none'; img-src *; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'") {
    throw 'Downloaded HTML has wrong title, missing inert structure/CSP or active/external elements'
  }
  return $parsed
}

function Read-CompactDocumentExport([string]$File,[switch]$Incremented) {
  $zip = [IO.Compression.ZipFile]::OpenRead($File)
  $entries = [ordered]@{}
  $values = @{}
  $svgCount = if ($UniqueDocumentExport) { $report.fixture.unique.count } elseif ($LargeDocumentExport) { $report.fixture.large.typstContexts + [int][bool]$Incremented } else { 2 }
  $wanted = @('index.html','report.json','media/a1.png') + @(1..$svgCount | ForEach-Object { "formula/f$_.svg" })
  try {
    if ($zip.Entries.Count -ne $wanted.Count) { throw "Unexpected compact ZIP entry count: $($zip.Entries.Count) of $($wanted.Count)" }
    foreach ($entry in $zip.Entries) {
      $path = $entry.FullName
      if ($entries.Contains($path) -or $path -cnotin $wanted -or
          $entry.Length -le 0 -or $entry.Length -gt 4MB) { throw "Unexpected ZIP member: $path" }
      $stream = $entry.Open()
      try {
        $bytes = [byte[]]::new($entry.Length)
        $stream.ReadExactly($bytes,0,$bytes.Length)
        if ($stream.ReadByte() -ne -1) { throw "Trailing ZIP member bytes: $path" }
      } finally { $stream.Dispose() }
      $values[$path] = $bytes
      $mime = switch ([IO.Path]::GetExtension($path)) {
        '.html' { 'text/html' }
        '.json' { 'application/json' }
        '.svg' { if ($utf8.GetString($bytes) -cnotmatch '^<svg(?:\s|>)' -or $utf8.GetString($bytes) -cnotmatch '</svg>$') { throw "Not SVG: $path" }; 'image/svg+xml' }
        '.png' { if ((Byte-Hash $bytes) -cne $report.fixture.assetSha256) { throw 'ZIP raster bytes differ from owned PNG' }; 'image/png' }
      }
      $entries[$path] = [ordered]@{mime=$mime; bytes=$bytes.Length; compressedBytes=$entry.CompressedLength; sha256=(Byte-Hash $bytes)}
    }
  } finally { $zip.Dispose() }
  return [ordered]@{members=$entries; report=(ConvertFrom-Json -AsHashtable ($utf8.GetString($values['report.json'])));
    html=(Inspect-ExportHtml ($utf8.GetString($values['index.html'])))}
}

function Assert-DocumentArtifacts($Portable,$Compact) {
  $fixture = $report.fixture
  $n = $fixture.inlineCount
  if ($Portable.csp -cne "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'" -or
      $Compact.html.csp -cne "default-src 'none'; img-src data: 'self' file:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'") {
    throw 'Portable and compact HTML do not enforce their exact offline CSP'
  }
  foreach ($html in @($Portable,$Compact.html)) {
    $rows = @($html.rows)
    $inlineRows = @($rows | Where-Object { $_.display -ceq 'inline' -and $_.source -ceq $fixture.inline -and $null -ne $_.image -and -not $_.formulaFailure })
    $blockRows = @($rows | Where-Object { $_.display -ceq 'block' -and $_.source -ceq $fixture.block -and $null -ne $_.image -and -not $_.formulaFailure })
    $failedRows = @($rows | Where-Object { $_.display -ceq 'block' -and $_.source -ceq $fixture.invalid -and $_.formulaFailure -and $null -eq $_.image -and -not $_.mathMl })
    if ($rows.Count -ne ($n + 3) -or @($rows.id | Select-Object -Unique).Count -ne $rows.Count -or
        $inlineRows.Count -ne $n -or $blockRows.Count -ne 1 -or $failedRows.Count -ne 1 -or
        @($inlineRows.image | Select-Object -Unique).Count -ne 1 -or $html.resources.Count -ne 2 -or
        @($rows | Where-Object { $null -ne $_.image -and ($_.width -le 0 -or $_.height -le 0) }).Count -gt 0 -or
        @($rows | Where-Object { $_.display -ceq 'block' -and ($_.fraction -join ',') -ceq '1,2' }).Count -ne 1 -or
        $html.otherImages.Count -ne 1 -or $html.issues.Count -ne 1 -or $html.issues[0] -cne "$($failedRows[0].id): compile") {
      throw 'Downloaded HTML formula/raster/issue counts or routing differ from fixture'
    }
  }
  $r = $Compact.report
  if ($r.formulas -ne ($n + 3) -or $r.exportedFormulas -ne ($n + 2) -or $r.failedFormulas -ne 1 -or $r.uniqueSvgFiles -ne 2 -or
      $r.cachedOrRepeated -lt ($n-1) -or $r.failures.Count -ne 1 -or $r.failures[0].code -cne 'compile' -or
      $Compact.html.issues[0] -cne "$($r.failures[0].id): compile" -or $Compact.html.otherImages[0].src -cne 'media/a1.png') {
    throw 'Compact report does not agree with the HTML and fixture'
  }
  for ($i=0; $i -lt 2; $i++) {
    $path = $Compact.html.resources[$i]
    $m = [regex]::Match($Portable.resources[$i],'^data:image/svg\+xml;base64,([A-Za-z0-9+/=]+)$')
    if (-not $m.Success -or $path -cnotmatch '^formula/f[12]\.svg$' -or
        (Byte-Hash ([Convert]::FromBase64String($m.Groups[1].Value))) -cne $Compact.members[$path].sha256) {
      throw 'Portable data-URI and compact member SVG do not match'
    }
  }
  $image = [regex]::Match($Portable.otherImages[0].src,'^data:image/png;base64,([A-Za-z0-9+/=]+)$')
  if (-not $image.Success -or (Byte-Hash ([Convert]::FromBase64String($image.Groups[1].Value))) -cne $fixture.assetSha256) {
    throw 'Portable embedded raster does not match the original PNG'
  }
  $cols = { param($row) "$($row.id)/$($row.display)/$($row.source)/$($row.image)/$($row.mathMl)/$($row.formulaFailure)" }
  if ((($Portable.rows | ForEach-Object { & $cols $_ }) -join "`n") -cne (($Compact.html.rows | ForEach-Object { & $cols $_ }) -join "`n")) {
    throw 'Portable and compact formula rows differ'
  }
}

function Assert-LargeExportShape($Html,[switch]$Incremented) {
  $f = $report.fixture
  $large = $f.large
  $rows = @($Html.rows)
  $expectedUnique = $large.typstContexts + [int][bool]$Incremented
  $images = @($rows | Where-Object { $null -ne $_.image })
  if ($rows.Count -ne $large.positions -or $rows.Count -lt 3000 -or @($rows.id | Select-Object -Unique).Count -ne $rows.Count -or
      $images.Count -ne ($large.inlinePositions + 1) -or $Html.resources.Count -ne $expectedUnique -or
      @($images | Where-Object { $_.width -le 0 -or $_.height -le 0 -or $_.formulaFailure }).Count) {
    throw 'Large export dropped formula positions or retained an unexpected set of SVGs'
  }
  $inline = @($images | Where-Object display -ceq 'inline')
  $block = @($images | Where-Object display -ceq 'block')
  if ($block.Count -ne 1 -or $block[0].source -cne $f.block -or $inline.Count -ne $large.inlinePositions -or
      @($inline | Where-Object image -eq $block[0].image).Count) {
    throw 'Same exact source was not retained as distinct inline and block contexts'
  }
  $resources = [Collections.Generic.HashSet[int]]::new()
  [void]$resources.Add($block[0].image)
  $groups = @($inline | Group-Object source -CaseSensitive)
  if ($groups.Count -ne ($large.contexts.Count + [int][bool]$Incremented)) { throw 'Unexpected distinct inline contexts' }
  foreach ($group in $groups) {
    $source = $group.Group[0].source
    $count = $f.inlineCount
    if ($Incremented -and $source -ceq $large.newSource) { $count = 1 }
    elseif ($source -cnotin $large.contexts) { throw "Unexpected large export source: $source" }
    elseif ($Incremented -and $source -ceq $f.inline) { $count-- }
    $distinct = @($group.Group.image | Select-Object -Unique)
    if ($group.Count -ne $count -or $distinct.Count -ne 1 -or -not $resources.Add($distinct[0])) {
      throw "Formula $source did not reuse exactly its own resource ($($group.Count) positions)"
    }
  }
  if ($resources.Count -ne $expectedUnique -or @($resources | Where-Object { $_ -lt 0 -or $_ -ge $Html.resources.Count }).Count) {
    throw 'Large export resource references do not exhaust the distinct context table'
  }
  $failures = @($rows | Where-Object formulaFailure)
  if ($failures.Count -ne 1 -or $failures[0].source -cne $f.invalid -or $failures[0].display -cne 'block' -or
      $Html.issues.Count -ne 1 -or $Html.issues[0] -cne "$($failures[0].id): compile" -or
      @($rows | Where-Object { $_.display -ceq 'block' -and ($_.fraction -join ',') -ceq '1,2' }).Count -ne 1 -or
      $Html.otherImages.Count -ne 1) { throw 'Large export mixed-source formula and issue readback mismatch' }
}

function Assert-LargeExportZip($Zip,[int]$Rendered,[switch]$Incremented) {
  $large = $report.fixture.large
  $r = $Zip.report
  Assert-LargeExportShape $Zip.html -Incremented:$Incremented
  if ($r.formulas -ne $large.positions -or $r.exportedFormulas -ne ($large.positions-1) -or $r.failedFormulas -ne 1 -or
      $r.uniqueSvgFiles -ne ($large.typstContexts + [int][bool]$Incremented) -or $r.rendered -ne $Rendered -or
      $r.cachedOrRepeated -ne ($r.exportedFormulas-$Rendered) -or $r.failures.Count -ne 1 -or $r.failures[0].code -cne 'compile' -or
      $Zip.html.issues[0] -cne "$($r.failures[0].id): compile" -or $Zip.html.otherImages[0].src -cne 'media/a1.png' -or
      $Zip.html.csp -cne "default-src 'none'; img-src data: 'self' file:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'") {
    throw "Large ZIP report does not match expected native execution ($Rendered rendered)"
  }
  foreach ($path in @($Zip.html.resources)) {
    if ($path -cnotmatch '^formula/f[1-9][0-9]*\.svg$' -or $Zip.members[$path].mime -cne 'image/svg+xml') { throw 'Large compact HTML referred to an invalid SVG member' }
  }
}

function Assert-LargeExportBaseline($Portable,$Compact,$Warm) {
  $f = $report.fixture
  Assert-LargeExportShape $Portable
  # One newly rendered success per real Typst context and one for native KaTeX.
  Assert-LargeExportZip $Compact ($f.large.typstContexts + 1)
  Assert-LargeExportZip $Warm 0
  if ($Portable.csp -cne "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'") { throw 'Large portable CSP mismatch' }
  $represent = { param($row) "$($row.id)|$($row.display)|$($row.source)|$($row.width)|$($row.height)|$($row.image)|$($row.mathMl)|$($row.formulaFailure)" }
  $wanted = ($Portable.rows | ForEach-Object { & $represent $_ }) -join "`n"
  foreach ($zip in @($Compact,$Warm)) {
    if ((($zip.html.rows | ForEach-Object { & $represent $_ }) -join "`n") -cne $wanted) { throw 'Large HTML/ZIP formula position tables differ' }
    for ($i=0; $i -lt $Portable.resources.Count; $i++) {
      $m = [regex]::Match($Portable.resources[$i], '^data:image/svg\+xml;base64,([A-Za-z0-9+/=]+)$')
      if (-not $m.Success -or (Byte-Hash ([Convert]::FromBase64String($m.Groups[1].Value))) -cne $zip.members[$zip.html.resources[$i]].sha256) {
        throw 'Large portable and compact SVG bytes differ'
      }
    }
  }
  $png = [regex]::Match($Portable.otherImages[0].src, '^data:image/png;base64,([A-Za-z0-9+/=]+)$')
  if (-not $png.Success -or (Byte-Hash ([Convert]::FromBase64String($png.Groups[1].Value))) -cne $f.assetSha256) { throw 'Large portable PNG bytes differ' }
}

function ExportStorageState {
  $f = $report.fixture
  return [ordered]@{documentSha256=(Get-FileHash -LiteralPath $f.syPath).Hash.ToLowerInvariant();
    assetSha256=(Get-FileHash -LiteralPath $f.assetFile).Hash.ToLowerInvariant();
    settingsSha256=(Get-FileHash -LiteralPath $f.settingsPath).Hash.ToLowerInvariant(); snapshot=@(Snapshot $f.docId)}
}

function Invoke-LargeExportIncrement {
  $ev = $report.documentExport
  $f = $report.fixture
  $large = $f.large
  $m = [ordered]@{ownedBlock=$large.editBlock; previousFormula=$f.inline; newFormula=$large.newSource;
    before=ExportStorageState; attempted=$false; passed=$false}
  $ev.increment = $m
  $m.baselineHashesMatch = $m.before.documentSha256 -ceq $f.beforeSha256 -and $m.before.assetSha256 -ceq $f.assetSha256 -and $m.before.settingsSha256 -ceq $f.settingsSha256
  $m.baselineSnapshotsMatch = (ConvertTo-Json -InputObject $f.before -Depth 9 -Compress) -ceq (ConvertTo-Json -InputObject $m.before.snapshot -Depth 9 -Compress)
  if (-not $m.baselineHashesMatch -or -not $m.baselineSnapshotsMatch) { throw 'Refusing change: baseline exports altered fixture storage' }
  if (-not $report.workspaceVerified -or $large.editBlock -notmatch '^\d{14}-[a-z0-9]{7}$') { throw 'Refusing change outside an owned fixture' }
  $target = @(Kernel-Call '/api/query/sql' @{stmt="select id from blocks where id = '$($large.editBlock)' and root_id = '$($f.docId)' and box = '$($f.notebook)' and type = 'p'"})
  if ($target.Count -ne 1 -or $target[0].id -cne $large.editBlock) { throw 'Refusing change: isolated fixture block ownership check failed' }
  $beforeDoc = ConvertFrom-Json -AsHashtable -Depth 60 ([IO.File]::ReadAllText($f.syPath,$utf8))
  $beforeBlocks = @($beforeDoc.Children)
  $saved = @($beforeBlocks | Where-Object ID -ceq $large.editBlock)
  if ($saved.Count -ne 1 -or $saved[0].Type -cne 'NodeParagraph') { throw 'Owned document did not contain the target paragraph' }
  $marks = @($saved[0].Children | Where-Object { $_.Type -ceq 'NodeTextMark' -and $_.TextMarkType -ceq 'inline-math' })
  if ($marks.Count -ne 10 -or @($marks | Where-Object TextMarkInlineMathContent -cne $f.inline).Count) { throw 'Owned paragraph does not contain ten exact formula repeats' }
  $marks[0].TextMarkInlineMathContent = $large.newSource
  $expectedChildren = ConvertTo-Json -InputObject $saved[0].Children -Depth 60 -Compress
  $firstSource = $large.originalParagraph.IndexOf($f.inline,[StringComparison]::Ordinal)
  if ($firstSource -lt 0) { throw 'Single edit marker missing from fixture seed' }
  $newParagraph = $large.originalParagraph.Remove($firstSource,$f.inline.Length).Insert($firstSource,$large.newSource)
  $m.writeMarkdown = $newParagraph
  $m.attempted = $true
  [void](Kernel-Call '/api/block/updateBlock' @{dataType='markdown'; id=$large.editBlock; data=$newParagraph; lockType=$true})
  $watch = [Diagnostics.Stopwatch]::StartNew()
  do {
    $afterDoc = ConvertFrom-Json -AsHashtable -Depth 60 ([IO.File]::ReadAllText($f.syPath,$utf8))
    $afterBlocks = @($afterDoc.Children)
    $edited = @($afterBlocks | Where-Object ID -ceq $large.editBlock)
    $changed = if ($edited.Count -eq 1) { ConvertTo-Json -InputObject $edited[0].Children -Depth 60 -Compress } else { '' }
    if ($changed -ceq $expectedChildren) { break }
    Start-Sleep -Milliseconds 200
  } while ($watch.Elapsed.TotalSeconds -lt 10)
  $sameOrder = ($beforeBlocks.ID -join ',') -ceq ($afterBlocks.ID -join ',')
  $beforeSiblings = @($beforeBlocks | Where-Object ID -cne $large.editBlock)
  $afterSiblings = @($afterBlocks | Where-Object ID -cne $large.editBlock)
  $sameSiblings = (ConvertTo-Json -InputObject $beforeSiblings -Depth 60 -Compress) -ceq (ConvertTo-Json -InputObject $afterSiblings -Depth 60 -Compress)
  if (-not $sameOrder -or -not $sameSiblings -or $edited.Count -ne 1 -or $edited[0].Type -cne 'NodeParagraph' -or
      $changed -cne $expectedChildren) {
    throw 'Readback did not confirm exactly one changed formula and unchanged neighboring fixture blocks'
  }
  $m.onlyOwnedParagraphChanged = $true
  $m.afterEdit = ExportStorageState
  if ($m.afterEdit.documentSha256 -ceq $m.before.documentSha256 -or $m.afterEdit.assetSha256 -cne $m.before.assetSha256 -or $m.afterEdit.settingsSha256 -cne $m.before.settingsSha256) {
    throw 'Owned incremental write storage hashes do not match the expected change scope'
  }
  $ev.phase = 'increment'
  Select-ExportTarget 'menu'; Select-ExportTarget 'plugin'; Select-ExportTarget 'compact'
  $m.ready = Wait-ExportDialog 'ready'
  if (($m.ready.issues.Count -ne 1) -or $m.ready.issues[0] -cnotlike '*: compile' -or $m.ready.disabled -or
      ((Export-Observe).dialogs[-1].stages -join ',') -cne 'read,compile,assemble,verify,ready') { throw 'Incremental export did not reach a valid ready state' }
  $path = Get-ExportDownload "$($f.title)-math.zip" "$($f.title)-math-increment.zip"
  $m.zip = Read-CompactDocumentExport $path -Incremented
  Assert-LargeExportZip $m.zip 1 -Incremented
  $m.afterExport = ExportStorageState
  $m.afterExportHashesMatch = $m.afterEdit.documentSha256 -ceq $m.afterExport.documentSha256 -and
    $m.afterEdit.assetSha256 -ceq $m.afterExport.assetSha256 -and $m.afterEdit.settingsSha256 -ceq $m.afterExport.settingsSha256
  $m.afterExportSnapshotsMatch = (ConvertTo-Json -InputObject $m.afterEdit.snapshot -Depth 9 -Compress) -ceq (ConvertTo-Json -InputObject $m.afterExport.snapshot -Depth 9 -Compress)
  if (-not $m.afterExportHashesMatch -or -not $m.afterExportSnapshotsMatch) { throw 'Incremental export changed the controlled edited fixture bytes' }
  if (@($ev.downloadEvents | Where-Object method -ceq 'Browser.downloadWillBegin').Count -ne 4 -or
      @(Get-ChildItem -LiteralPath $downloadDir -Force).Count -ne 4 -or
      @($ev.requests | Where-Object { $_.phase -ceq 'increment' -and $_.path -ceq '/api/export/preview' -and
        $_.docId -ceq $f.docId -and $_.method -ceq 'POST' -and $_.status -eq 200 }).Count -ne 2) {
    throw 'Incremental browser download or native post-edit source verification mismatch'
  }
  $m.passed = $true
}

function Assert-UniqueCompact($Compact) {
  $f = $report.fixture
  $n = $f.unique.count
  $r = $Compact.report
  $html = $Compact.html
  if ($r.formulas -ne ($n+1) -or $r.exportedFormulas -ne $n -or $r.failedFormulas -ne 1 -or $r.uniqueSvgFiles -ne $n -or
      $r.rendered -ne $n -or $r.cachedOrRepeated -ne 0 -or $r.failures.Count -ne 1 -or $r.failures[0].code -cne 'compile' -or
      $html.rows.Count -ne ($n+1) -or $html.resources.Count -ne $n -or $html.issues.Count -ne 1 -or
      $html.issues[0] -cne "$($r.failures[0].id): compile" -or $html.otherImages.Count -ne 1 -or $html.otherImages[0].src -cne 'media/a1.png' -or
      $html.csp -cne "default-src 'none'; img-src data: 'self' file:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'") {
    throw 'Unique native compact report, full row count, resource manifest, or offline CSP mismatch'
  }
  $ids = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $references = [Collections.Generic.HashSet[int]]::new()
  for ($i=0; $i -lt $n; $i++) {
    $row = $html.rows[$i]
    $display = if ($i -lt $f.unique.inline) { 'inline' } else { 'block' }
    if (-not $ids.Add($row.id) -or $row.display -cne $display -or $row.source -cne (Get-UniqueFixtureSource $i) -or
        $row.formulaFailure -or $null -eq $row.image -or $row.image -lt 0 -or $row.image -ge $n -or
        -not $references.Add($row.image) -or $row.width -ne ($i+10) -or $row.height -ne 7) {
      throw "Unique compact position $i did not have exact source, display, distinct SVG and geometry; read $($row.display) $($row.width)x$($row.height)"
    }
    $path = $html.resources[$row.image]
    if ($path -cnotmatch '^formula/f[1-9][0-9]*\.svg$' -or $Compact.members[$path].mime -cne 'image/svg+xml') { throw "Wrong native SVG entry for unique row $i" }
  }
  $bad = $html.rows[$n]
  if (-not $ids.Add($bad.id) -or $bad.id -cne $r.failures[0].id -or $bad.display -cne 'block' -or $bad.source -cne $f.invalid -or
      -not $bad.formulaFailure -or $null -ne $bad.image -or $bad.mathMl -or $references.Count -ne $n) { throw 'Explicit illegal formula was not isolated from legal SVG positions' }
}

function Invoke-UniqueDocumentExport {
  $ev = $report.documentExport
  $f = $report.fixture
  $ev.phase = 'unique-cold'
  Select-ExportTarget 'menu'
  $ev.viewport = Browser-Eval "window.__e107Probe.uniqueViewport('$($f.docId)')"
  if ($ev.viewport.editors -ne 1 -or $ev.viewport.storedBlocksMounted -le 0 -or $null -eq $ev.viewport.total -or $ev.viewport.total -ne 0) {
    throw 'Expected one genuine native editor with fewer mounted positions than whole-document export'
  }
  Select-ExportTarget 'plugin'; Select-ExportTarget 'compact'
  $watch = [Diagnostics.Stopwatch]::StartNew()
  $ready = Wait-ExportDialog 'ready'
  $ev.elapsedAfterMenuMs = $watch.ElapsedMilliseconds
  $ev.ready.uniqueCold = $ready
  if (-not $ready.open -or $ready.title -cne $f.title -or $ready.disabled -or $ready.heading -cne '紧凑 ZIP · Compact ZIP' -or
      $ready.detailsHidden -or $ready.issues.Count -ne 1 -or $ready.issues[0] -cnotlike '*: compile') {
    throw 'Unique compact native dialog did not expose the expected one compile failure and enable download'
  }
  $stages = (Export-Observe).dialogs[-1].stages -join ','
  if ($stages -cne 'read,compile,assemble,verify,ready') { throw "Unexpected live whole-document stages: $stages" }
  $name = "$($f.title)-math.zip"
  $download = Get-ExportDownload $name $name
  $ev.phase = 'validate-unique'
  $ev.ui = Export-Observe
  $ev.browserTargets = @(Get-TabsTargets | Where-Object type -ceq 'page')
  if ($ev.browserTargets.Count -ne 1 -or $ev.browserTargets[0].targetId -cne $ev.pageId -or
      $ev.ui.dialogs.Count -ne 1 -or -not $ev.ui.dialogs[0].closed -or
      @($ev.ui.clicks | Where-Object { -not $_.trusted }).Count -or
      ($ev.ui.clicks.target -join ',') -cne 'doc-menu,compact,download' -or
      @(Get-ChildItem -LiteralPath $downloadDir -Force).Count -ne 1 -or
      @($ev.downloadEvents | Where-Object method -ceq 'Browser.downloadWillBegin').Count -ne 1) {
    throw 'Unique export was not from one confined native browser dialog and trusted download'
  }
  $reads = @($ev.requests | Where-Object { $_.phase -ceq 'unique-cold' -and $_.path -ceq '/api/export/preview' -and
    $_.method -ceq 'POST' -and $_.docId -ceq $f.docId -and $_.status -eq 200 -and $_.type -ceq 'Fetch' })
  if ($reads.Count -ne 2) { throw 'Unique export lacked successful native whole-document preview read and verification' }
  $ev.compact = Read-CompactDocumentExport $download
  Assert-UniqueCompact $ev.compact
  $ev.worker = Browser-Eval 'window.__e107Probe.uniqueWorker()'
  $n = $f.unique.count
  $posts = @($ev.worker.compiles)
  $trusted = @($ev.worker.terminals)
  $successful = @($trusted | Where-Object type -ceq 'success')
  $invalid = @($trusted | Where-Object invalid)
  if ($posts.Count -ne ($n+1) -or $trusted.Count -ne ($n+1) -or $successful.Count -ne $n -or $invalid.Count -ne 1 -or
      $invalid[0].display -cne 'block' -or $invalid[0].type -cne 'compile-error' -or @($trusted | Where-Object { -not $_.trusted }).Count -or
      @($ev.worker.initialized | Where-Object sdk -cne '0.6.1-rc3').Count -or -not $ev.worker.constructed -or -not $ev.worker.initialized.Count) {
    throw "Expected $n real trusted Worker successes and a distinct explicit failure; got $($posts.Count) posts and $($trusted.Count) terminals"
  }
  for ($i=0; $i -lt $n; $i++) {
    $width = $i+10
    $display = if ($i -lt $f.unique.inline) { 'inline' } else { 'block' }
    if ($posts[$i].width -ne $width -or $posts[$i].display -cne $display -or $posts[$i].key -cne $successful[$i].key -or
        $posts[$i].actor -ne $successful[$i].actor -or $successful[$i].bounds.width -ne $width -or $successful[$i].bounds.height -ne 7 -or
        $successful[$i].svgBytes -le 0) { throw "Worker tuple, source, order or exact geometry mismatch at unique position $i" }
  }
  if (-not $posts[$n].invalid -or $posts[$n].key -cne $invalid[0].key) { throw 'Invalid native control tuple did not match' }
  $ev.passed = $true
}

function Invoke-DocumentExport {
  $ev = $report.documentExport
  $fixture = $report.fixture
  $downloadDir = New-RunDirectory 'downloads'
  $artifactDir = New-RunDirectory 'artifacts'
  $ev.downloadDirectory = $downloadDir
  $ev.artifactDirectory = $artifactDir
  $debug = Invoke-RestMethod -Uri "$debugOrigin/json/version" -TimeoutSec 8 -NoProxy
  $browserEndpoint = [uri]$debug.webSocketDebuggerUrl
  if ($browserEndpoint.Scheme -cne 'ws' -or $browserEndpoint.Host -cne '127.0.0.1' -or $browserEndpoint.Port -ne $DebugPort -or
      $browserEndpoint.AbsolutePath -cnotmatch '^/devtools/browser/[0-9a-f-]+$') { throw 'Invalid owned browser CDP endpoint' }
  $browserSocket = [Net.WebSockets.ClientWebSocket]::new()
  try {
    $deadline = [Threading.CancellationTokenSource]::new(8000)
    try { $browserSocket.ConnectAsync($browserEndpoint,$deadline.Token).GetAwaiter().GetResult() | Out-Null } finally { $deadline.Dispose() }
    [void](Call-BrowserCdp 'Browser.setDownloadBehavior' @{behavior='allowAndName';downloadPath=$downloadDir;eventsEnabled=$true})
    $ev.downloadBehavior = 'Browser.setDownloadBehavior allowAndName + eventsEnabled'
    $ev.phase = 'boot'
    $source = [IO.File]::ReadAllText($documentProbePath,$utf8)
    if ($UniqueDocumentExport) { $source = 'globalThis.__e108UniqueWorkerMeasurement = true;' + "`n" + $source }
    $ev.documentScriptId = (Call-Cdp 'Page.addScriptToEvaluateOnNewDocument' @{source=$source}).identifier
    if (-not $ev.documentScriptId) { throw 'E1-07 document-start observer not registered' }
    $nav = Call-Cdp 'Page.navigate' @{url="$origin$entryPath"}
    if ($nav.errorText -or -not $nav.frameId) { throw 'Native desktop navigation failed' }
    $ev.frameId = $nav.frameId
    $ev.boot = Wait-SurfaceBootForExport
    Open-SurfaceDoc $fixture.docId
    if ($UniqueDocumentExport) { Invoke-UniqueDocumentExport; return }

    $scenarios = @(@{name='portable';kind='portable';file="$($fixture.title)-math.html"},
      @{name='compact';kind='compact';file="$($fixture.title)-math.zip"},
      @{name='warm';kind='compact';file="$($fixture.title)-math-warm.zip"})
    if ($LargeDocumentExport) { $scenarios = @($scenarios[1],$scenarios[0],$scenarios[2]) }
    foreach ($scenario in $scenarios) {
      $ev.phase = $scenario.name
      Select-ExportTarget 'menu'; Select-ExportTarget 'plugin'
      $other = if ($scenario.kind -ceq 'portable') { 'compact' } else { 'portable' }
      Select-ExportTarget $other -OnlyInspect
      Select-ExportTarget $scenario.kind
      $ready = Wait-ExportDialog 'ready'
      if (-not $ready.open -or $ready.title -cne $fixture.title -or $ready.disabled) {
        throw 'Ready native export dialog did not enable download for the fixture'
      }
      $heading = if ($scenario.kind -ceq 'portable') { '便携 HTML · Portable HTML' } else { '紧凑 ZIP · Compact ZIP' }
      if ($ready.heading -cne $heading) { throw 'Native menu item opened the wrong format dialog' }
      if ($scenario.name -ceq 'portable' -and -not $ready.detailsHidden) {
        Select-ExportTarget 'issues'
        $ready = Wait-ExportDialog 'ready' 5
      }
      $ev.ready[$scenario.name] = $ready
      $stages = (Export-Observe).dialogs[-1].stages -join ','
      if ($stages -cne 'read,compile,assemble,verify,ready') { throw "Unexpected live export stages: $stages" }
      $suggested = if ($scenario.kind -ceq 'portable') { "$($fixture.title)-math.html" } else { "$($fixture.title)-math.zip" }
      [void](Get-ExportDownload $suggested $scenario.file)
    }
    $ev.phase = 'cancel'
    Select-ExportTarget 'menu'; Select-ExportTarget 'plugin'
    # The only latency override is scoped to cancellation; no response or renderer is replaced.
    [void](Call-Cdp 'Network.emulateNetworkConditions' @{offline=$false;latency=1800;downloadThroughput=-1;uploadThroughput=-1})
    try {
      Select-ExportTarget 'compact'
      $reading = Wait-ExportDialog 'read' 5
      if (-not $reading.disabled -or -not $reading.open) { throw 'Cancel did not start from pending native read' }
      Select-ExportTarget 'cancel'
      Wait-ExportDialog 'closed' 5
    } finally { [void](Call-Cdp 'Network.emulateNetworkConditions' @{offline=$false;latency=0;downloadThroughput=-1;uploadThroughput=-1}) }
    $ev.phase = 'denied-preview'
    Select-ExportTarget 'menu'; Select-ExportTarget 'plugin'
    # Controlled failure of only the owned native preview request, not an API mock.
    [void](Call-Cdp 'Network.setBlockedURLs' @{urls=@("$origin/api/export/preview")})
    try {
      Select-ExportTarget 'portable'
      $errorView = Wait-ExportDialog 'error' 12
      if (-not $errorView.open -or -not $errorView.disabled -or -not $errorView.status) { throw 'Native read failure did not remain visible with download disabled' }
      $ev.errorView = $errorView
      Select-ExportTarget 'cancel'
      Wait-ExportDialog 'closed' 5
    } finally { [void](Call-Cdp 'Network.setBlockedURLs' @{urls=@()}) }
    [void](Call-BrowserCdp 'Browser.getVersion' @{})
    $ev.ui = Export-Observe
    $began = @($ev.downloadEvents | Where-Object method -ceq 'Browser.downloadWillBegin')
    $downloads = @(Get-ChildItem -LiteralPath $downloadDir -Force)
    if ($began.Count -ne 3 -or $downloads.Count -ne 3 -or @($downloads | Where-Object {$_.Name -cnotin $began.detail.guid}).Count -or
      $ev.ui.dialogs.Count -ne 5 -or @($ev.ui.dialogs | Where-Object {-not $_.closed}).Count -or
      ($ev.ui.dialogs[3].stages -join ',') -cne 'read' -or ($ev.ui.dialogs[4].stages -join ',') -cne 'read,error' -or
      @($ev.ui.clicks | Where-Object {-not $_.trusted}).Count -or @($ev.ui.clicks | Where-Object target -ceq 'doc-menu').Count -ne 5 -or
      @($ev.ui.clicks | Where-Object target -ceq 'download').Count -ne 3 -or @($ev.ui.clicks | Where-Object target -ceq 'cancel').Count -ne 2) {
      throw 'Trusted input, dialog closure, cancellation, or download confinement mismatch'
    }
    $nativeMenuReads = @($ev.requests | Where-Object { $_.path -ceq '/api/block/getDocInfo' -and $_.method -ceq 'POST' -and
      $_.docId -ceq $fixture.docId -and $_.status -eq 200 })
    if ($nativeMenuReads.Count -lt 1) { throw 'Trusted native menu input lacked a successful stock getDocInfo request' }
    foreach ($phase in @('portable','compact','warm')) {
      foreach ($expected in @('/api/export/preview','/api/attr/getBlockAttrs',"/$($fixture.assetPath)")) {
        $reads = @($ev.requests | Where-Object { $_.phase -ceq $phase -and $_.path -ceq $expected -and $_.status -eq 200 -and
          $_.type -ceq 'Fetch' -and ((($expected.StartsWith('/assets/')) -and $_.method -ceq 'GET') -or
            ($_.method -ceq 'POST' -and $_.docId -ceq $fixture.docId)) })
        if ($reads.Count -lt 2) { throw "Missing native read and verification: $phase $expected" }
      }
    }
    $ev.phase = 'validate-artifacts'
    $ev.portable = Inspect-ExportHtml ([IO.File]::ReadAllText($ev.artifacts["$($fixture.title)-math.html"].path,$utf8))
    $ev.compact = Read-CompactDocumentExport $ev.artifacts["$($fixture.title)-math.zip"].path
    $ev.warm = Read-CompactDocumentExport $ev.artifacts["$($fixture.title)-math-warm.zip"].path
    foreach ($name in @('portable','compact','warm')) {
      $ready = $ev.ready[$name]
      if ($ready.detailsHidden -or $ready.issues.Count -ne 1 -or $ready.issues[0] -cnotlike '*: compile') {
        throw 'Ready native export dialog did not disclose exactly the expected invalid formula'
      }
      if ($name -ceq 'portable' -and (-not $ready.detailsOpen -or $ready.issuesVisible.Count -ne 1 -or $ready.issuesVisible[0] -cne $ready.issues[0])) {
        throw 'Expanded issue list did not visibly disclose the failed formula'
      }
    }
    if ($LargeDocumentExport) { Assert-LargeExportBaseline $ev.portable $ev.compact $ev.warm }
    else {
      Assert-DocumentArtifacts $ev.portable $ev.compact
      Assert-DocumentArtifacts $ev.portable $ev.warm
      if ($ev.warm.report.rendered -ne 0 -or $ev.warm.report.cachedOrRepeated -ne ($fixture.inlineCount + 2)) {
        throw 'Warm repeated export did not reuse every successful formula'
      }
    }
    $ev.sizeComparison = [ordered]@{
      portableBytes=$ev.artifacts["$($fixture.title)-math.html"].bytes
      compactBytes=$ev.artifacts["$($fixture.title)-math.zip"].bytes
    }
    $ev.sizeComparison.percentSmaller = 100*(1 - $ev.sizeComparison.compactBytes / $ev.sizeComparison.portableBytes)
    if ($ev.sizeComparison.percentSmaller -le 0 -or ($LargeDocumentExport -and $ev.sizeComparison.percentSmaller -lt 70)) {
      throw 'Compact ZIP did not meet the required repeated-formula size reduction'
    }
    if ($LargeDocumentExport) { Invoke-LargeExportIncrement }
    $ev.passed = $true
  } catch {
    try { Save-ExportPreviewDiagnostic } catch { $ev.previewDiagnosticFailure = $_.Exception.Message }
    throw
  } finally {
    try { $ev.ui = Export-Observe } catch { $ev.observeFailure = $_.Exception.Message }
    $browserSocket.Dispose()
  }
}

function Save-ExportPreviewDiagnostic {
  $ev = $report.documentExport
  $actual = @($ev.requestById.GetEnumerator() | Where-Object {
    $_.Value.path -ceq '/api/export/preview' -and $_.Value.docId -ceq $report.fixture.docId -and $_.Value.status -eq 200 -and $_.Value.phase -ceq $ev.phase
  } | Sort-Object { $_.Value.ordinal } | Select-Object -Last 2)
  $texts = @()
  foreach ($row in $actual) {
    $wire = Call-Cdp 'Network.getResponseBody' @{requestId=$row.Key}
    $body = if ($wire.base64Encoded) { $utf8.GetString([Convert]::FromBase64String($wire.body)) } else { $wire.body }
    if ($body.Length -gt 1MB) { throw 'Fixture preview response exceeded diagnostic limit' }
    $preview = ConvertFrom-Json -AsHashtable $body
    if ($preview.code -ne 0 -or $preview.data.html -isnot [string]) { throw 'Native preview shape differs' }
    $texts += $preview.data.html
  }
  $ev.previewDiagnostic = [ordered]@{count=$texts.Count; sha256=@($texts | ForEach-Object { Byte-Hash ($utf8.GetBytes($_)) })}
  if ($texts.Count -eq 2 -and $texts[0] -cne $texts[1]) {
    $i = 0
    $a,$b = $texts
    while ($i -lt [Math]::Min($a.Length,$b.Length) -and $a[$i] -ceq $b[$i]) { $i++ }
    $from = [Math]::Max(0,$i-60)
    $ev.previewDiagnostic.firstDiffOffset = $i
    $ev.previewDiagnostic.firstDiffContext = @($texts | ForEach-Object { $_.Substring($from,[Math]::Min($_.Length-$from,160)) })
  }
}

function Wait-SurfaceBootForExport {
  $clock = [Diagnostics.Stopwatch]::StartNew()
  do {
    $boot = Browser-Eval '({href:location.href, frontend:document.documentElement?.getAttribute("data-frontend"), open:typeof window.openFileByURL, mode:window.__typstNextRenderMode?.get(), probe:typeof globalThis.__e107Probe?.observe})'
    if ($boot.href -ceq "$origin$entryPath" -and $boot.frontend -ceq 'browser-desktop' -and $boot.open -ceq 'function' -and
      $boot.mode -ceq 'katex-first' -and $boot.probe -ceq 'function') { return $boot }
    $report.documentExport.lastBoot = $boot
    Start-Sleep -Milliseconds 200
  } while ($clock.Elapsed.TotalSeconds -lt 30)
  throw 'Fixture browser-desktop did not boot with exact candidate in KaTeX-first mode'
}

function Invoke-RegistryProbe([uri]$Uri, [string]$Doc, [string[]]$BlockIds) {
  $socket = [Net.WebSockets.ClientWebSocket]::new()
  $buffer = [byte[]]::new(65536)
  $resolvedPoints = [Collections.Generic.List[object]]::new()
  if ($CheckExportAging -or $CheckDiagnosticWorkflow -or $CheckPatchedSurfaces -or $CheckPatchedTabs) { $pluginScripts = @{} }
  $alerts = [Collections.Generic.List[string]]::new()
  $initial = $null
  $script:messageId = 0
  try {
    $deadline = [Threading.CancellationTokenSource]::new(8000)
    try { $socket.ConnectAsync($Uri, $deadline.Token).GetAwaiter().GetResult() | Out-Null } finally { $deadline.Dispose() }
    [void](Call-Cdp 'Debugger.enable' @{})
    [void](Call-Cdp 'Runtime.enable' @{})
    [void](Call-Cdp 'Page.enable' @{})
    [void](Call-Cdp 'Network.enable' @{})
    [void](Call-Cdp 'Network.setCacheDisabled' @{cacheDisabled=$true})
    if ($CheckDocumentModeNative) { Invoke-DocumentModeNative; return }
    if ($CheckPatchedTabs) { try { Invoke-PatchedTabs } finally { $report.patchedTabs.worker = @(Browser-Eval 'window.__e108Tabs?.worker()') }; return }
    if ($CheckPatchedSurfaces) { Invoke-PatchedSurfaces; return }
    if ($CheckDocumentExport) { Invoke-DocumentExport; return }
    $probe = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'probe-e1-01-registry.js'), $utf8)
    $pageUrl = "$origin$entryPath"
    if ($CheckPresetRefresh) {
      $probe += "`n" + [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'probe-e1-02-registry-preset.js'), $utf8)
      $pageUrl += '?typst-debug=1'
    }
    [void](Call-Cdp 'Page.addScriptToEvaluateOnNewDocument' @{source=$probe})
    if ($CheckDiagnosticWorkflow) {
      try {
        # Never send even the benign relative image request if the browser renders
        # the marker as markup. This adds a denial for the marker only.
        [void](Call-Cdp 'Network.setBlockedURLs' @{urls=@('*e105-marker*')})
        $report.diagnosticWorkflow.markerNetworkBlocked = $true
        $source = [IO.File]::ReadAllText($diagnosticProbePath, $utf8)
        $installed = Call-Cdp 'Page.addScriptToEvaluateOnNewDocument' @{source=$source}
        $report.diagnosticWorkflow.documentScriptId = $installed.identifier
        if (-not $installed.identifier) { throw 'Could not register diagnostic document-start Worker observer' }
        Install-DiagnosticNativeCapture
      } catch { $report.diagnosticWorkflow.failure = $_.Exception.Message }
    }
    if ($CheckExportAging) {
      try {
        $agingProbe = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'probe-e1-03-export-aging.js'), $utf8).TrimEnd().TrimEnd(';')
        $source = @"
globalThis.__e103ExportAging = (
$agingProbe
);
globalThis.__e103ExportAging.install();
globalThis.__e103ExportAgingInstalled = true;
"@
        $installed = Call-Cdp 'Page.addScriptToEvaluateOnNewDocument' @{source=$source}
        $report.exportAging.documentScriptId = $installed.identifier
        if (-not $installed.identifier) { throw 'CDP did not register the export aging document-start probe' }
      } catch { $report.exportAging.failure = $_.Exception.Message }
    }
    $points = @(Install-RegistryLogpoints)
    $nav = Call-Cdp 'Page.navigate' @{url=$pageUrl}
    if ($nav.errorText) { throw "Navigation failed: $($nav.errorText)" }
    $clock = [Diagnostics.Stopwatch]::StartNew()
    do {
      Start-Sleep -Milliseconds 250
      $ready = Call-Cdp 'Runtime.evaluate' @{expression='({href:location.href, boot:document.documentElement?.getAttribute("data-startup-state"), fileOpen:typeof window.openFileByURL, mode:window.__typstNextRenderMode?.get()??null, style:!!document.getElementById("siyuan-typst-plugin-next-style")})';returnByValue=$true}
      $initial = $ready.result.value
      if ($initial.fileOpen -eq 'function' -and $initial.mode -eq 'typst-first') { break }
    } while ($clock.ElapsedMilliseconds -lt 30000)
    if ($initial.fileOpen -ne 'function' -or $initial.mode -ne 'typst-first') { throw 'Fixture host/plugin did not complete boot in Typst-first mode' }
    if (([uri]$initial.href).GetLeftPart([UriPartial]::Authority) -cne $origin) { throw 'Unexpected fixture browser origin' }
    if ($CheckAssetPrefix) {
      $metaObservation = Call-Cdp 'Runtime.evaluate' @{expression="({href:location.href, secure:isSecureContext, values:Array.from(document.head.querySelectorAll('meta[name=$assetMetaName]'), m=>m.getAttribute('content'))})";returnByValue=$true}
      $metaObservation = $metaObservation.result.value
      $report.assetPrefix.browserMeta = $metaObservation
      if ($metaObservation.href -cne $pageUrl -or -not $metaObservation.secure -or
          $metaObservation.values.Count -ne 1 -or $metaObservation.values[0] -cne $assetPrefix) { throw 'Unexpected browser asset-prefix meta or origin' }
    }
    $probeCheck = Call-Cdp 'Runtime.evaluate' @{expression='typeof window.__e1RegistrySnapshot';returnByValue=$true}
    if ($probeCheck.result.value -ne 'function') {
      [void](Call-Cdp 'Runtime.evaluate' @{expression=$probe;returnByValue=$true})
      $probeCheck = Call-Cdp 'Runtime.evaluate' @{expression='typeof window.__e1RegistrySnapshot';returnByValue=$true}
      if ($probeCheck.result.value -ne 'function') { throw 'Unable to initialize the observation-only probe' }
    }
    if ($CheckExportAging -and -not $report.exportAging.failure) {
      try {
        $hooks = Call-Cdp 'Runtime.evaluate' @{expression='({installed:globalThis.__e103ExportAgingInstalled===true,run:typeof globalThis.__e103ExportAging?.run,schedulerSubmit:typeof globalThis.__e103ExportAging?.schedulerSubmit,exportHook:typeof globalThis.__siyuanBakeMathForExport})';returnByValue=$true}
        $report.exportAging.hooks = $hooks.result.value
        if (-not $hooks.result.value.installed -or $hooks.result.value.run -cne 'function' -or
            $hooks.result.value.schedulerSubmit -cne 'function' -or $hooks.result.value.exportHook -cne 'function') {
          throw 'Document-start export aging probe or native plugin export hook is unavailable'
        }
        Install-ExportAgingLogpoint $report.exportAging
      } catch { $report.exportAging.failure = $_.Exception.Message }
    }
    [void](Call-Cdp 'Runtime.evaluate' @{expression="window.openFileByURL('siyuan://blocks/$Doc')";awaitPromise=$true;returnByValue=$true})
    $clock.Restart()
    $snapshot = $null
    $idsJson = ConvertTo-Json -InputObject $BlockIds -Compress
    do {
      Start-Sleep -Milliseconds 250
      $rv = Call-Cdp 'Runtime.evaluate' @{expression="JSON.stringify({href:location.href,probe:typeof window.__e1RegistrySnapshot,snapshot:window.__e1RegistrySnapshot?.('$origin','$Doc',$idsJson)??null})";returnByValue=$true}
      $observation = ConvertFrom-Json -AsHashtable $rv.result.value
      if ($observation.snapshot) { $snapshot = $observation.snapshot }
      if ($snapshot.math.Count -eq 2 -and @($snapshot.math | Where-Object { $_.width -gt 0 }).Count -eq 1 -and @($snapshot.math | Where-Object { $_.katexVisible }).Count -eq 1 -and $snapshot.trace.Count -ge 10) { break }
    } while ($clock.ElapsedMilliseconds -lt 45000)
    $registryResolved = $resolvedPoints.ToArray()
    if ($CheckDiagnosticWorkflow) {
      $registryResolved = @($registryResolved | Where-Object { $_.breakpointId -cne $report.diagnosticWorkflow.nativeCapture.breakpointId })
    }
    $baseline = [ordered]@{snapshot=$snapshot; probeState=$observation.probe; browserUrl=$observation.href; requestedPoints=$points; resolvedPoints=$registryResolved; cacheDisabled=$true}
    if ($CheckPresetRefresh) {
      try {
        # Do not invoke the settings hook unless the original E1-01 proof passed.
        Assert-RegistryTrace $baseline $report.fixture.before
        Invoke-PresetRefresh $Doc $idsJson $baseline
      } catch {
        # Return the baseline so the outer gate can still compare stored fixture state.
        $report.presetRefresh.failure = $_.Exception.Message
      }
    }
    if ($CheckExportAging -and -not $report.exportAging.failure) {
      try {
        Assert-RegistryTrace $baseline $report.fixture.before
        Invoke-ExportAging $Doc $BlockIds
      } catch {
        # Preserve the verified baseline and let the outer gate snapshot stored fixture state.
        $report.exportAging.failure = $_.Exception.Message
      }
    }
    if ($CheckDiagnosticWorkflow -and -not $report.diagnosticWorkflow.failure) {
      try {
        Assert-RegistryTrace $baseline $report.fixture.before
        Confirm-DiagnosticNativeCapture
        Invoke-DiagnosticWorkflow $Doc $BlockIds $baseline
      } catch {
        # Still compare the fixture's stored attributes, sources and bytes after any failure.
        $report.diagnosticWorkflow.failure = $_.Exception.Message
      }
    }
    return $baseline
  } finally {
    $report.initialBrowser = $initial
    $report.browserAlerts = @($alerts.ToArray())
    $socket.Dispose()
  }
}

function Assert-RegistryTrace($Rendered, [object[]]$Before) {
  $s = $Rendered.snapshot
  if ($s.mode -ne 'typst-first' -or $s.math.Count -ne 2) { throw 'Fixture did not open both formulas in Typst-first mode' }
  $ok, $bad = $s.math
  if ($ok.source -cne '\t{ a+b }' -or $bad.source -cne '\frac{1}{2}' -or $ok.id -eq $bad.id -or
      $ok.id -notin $Before.id -or $bad.id -notin $Before.id) { throw 'Mounted fixture IDs or math sources differ from expected' }
  if (-not $ok.claimed -or $ok.previews -ne 1 -or $ok.width -le 0 -or $ok.height -le 0 -or $ok.katex) { throw 'Expected exactly one visible Typst SVG on the successful claim' }
  if ($bad.claimed -or $bad.previews -ne 0 -or -not $bad.katexVisible -or $bad.fallback -ne '1') { throw 'Expected visible KaTeX only on the failed claim' }
  if ($Rendered.requestedPoints.Count -ne @($Rendered.resolvedPoints | ForEach-Object { $_.breakpointId } | Select-Object -Unique).Count) { throw 'Not all host logpoints resolved' }
  foreach ($row in $s.math) {
    if ($null -eq $row.node) { throw 'No genuine host trace for a mounted formula' }
    $trace = @($s.trace | Where-Object { $_.node -eq $row.node -and $_.id -eq $row.id })
    $last = $null
    foreach ($item in $trace) {
      if ($item.stage -eq 'claim') { $last = $item }
    }
    if ($null -eq $last.call -or $last.detail -cne "$pluginName/$pluginName") { throw 'No genuine renderer selection for the mounted formula' }
    $steps = @($trace | Where-Object { $_.call -eq $last.call })
    $wanted = if ($row.id -eq $ok.id) { 'claim,claim-record,render-result,visible' } else { 'claim,claim-record,render-result,release,fallback-batch,katex-render' }
    if (($steps.stage -join ',') -cne $wanted) { throw "Unexpected registry sequence for $($row.id): $($steps.stage -join ',')" }
    if ($steps[1].detail -cne $last.detail -or $steps[2].detail -isnot [bool] -or $steps[2].detail -ne ($row.id -eq $ok.id)) { throw 'Plugin registry owner or render result did not match the case' }
    if ($row.id -eq $bad.id) {
      $releaseState = $steps[3].detail
      if ($releaseState.error -cne 'renderer declined' -or -not $releaseState.aborted -or -not $releaseState.claimAbsent -or
          -not $releaseState.unmarked -or $steps[5].detail -cne 'string') { throw 'Failed render did not release the claim and enter the native KaTeX branch' }
    }
  }
}

function Observe-DocumentModeCDP($Message) {
  $ev = $report.documentMode
  if ($Message.method -ceq 'Network.requestWillBeSent') {
    $request = $Message.params.request
    if ($request.url -cin @("$origin/api/attr/getBlockAttrs","$origin/api/attr/setBlockAttrs","$origin/api/block/getDocInfo","$origin/api/transactions") -or
        $request.url -ceq "$origin${pluginRoute}typst-worker.mjs") {
      $body = if ($request.postData) { try { ConvertFrom-Json -AsHashtable $request.postData } catch { $null } } else { $null }
      $row = [ordered]@{ordinal=$ev.requests.Count;phase=$ev.phase;path=([uri]$request.url).AbsolutePath;method=$request.method;
        id=$body.id;attrs=$body.attrs;requestId=$Message.params.requestId;status=$null;finished=$false}
      $ev.requests.Add($row)
      $ev.requestById[$row.requestId] = $row
    }
  } elseif ($Message.method -cin @('Network.responseReceived','Network.loadingFinished','Network.loadingFailed')) {
    $row = $ev.requestById[$Message.params.requestId]
    if ($row) {
      if ($Message.method -ceq 'Network.responseReceived') { $row.status = $Message.params.response.status }
      elseif ($Message.method -ceq 'Network.loadingFinished') { $row.finished = $true }
      else { $row.error = $Message.params.errorText }
    }
  }
}

function New-NativeModeDoc([string]$Notebook,[string]$Title,[string]$Markdown,[hashtable[]]$Cases) {
  $clock = [Diagnostics.Stopwatch]::StartNew()
  do {
    $r = Kernel-Request '/api/filetree/createDocWithMd' @{notebook=$Notebook;path="/$Title";markdown=$Markdown;withMath=$true}
    if ($r.code -eq 0) { break }
    if ($r.data.reason -cne 'indexUnavailable') { throw "Mode fixture creation failed: $($r.msg)" }
    Start-Sleep -Milliseconds 350
  } while ($clock.ElapsedMilliseconds -lt 8000)
  if ($r.code -ne 0) { throw 'No ready fixture path index' }
  $docId = if ($r.data -is [string]) { $r.data } else { $r.data.id }
  if ($docId -notmatch '^\d{14}-[a-z0-9]{7}$') { throw 'Invalid mode document fixture ID' }
  $path = Join-Path $ws "data/$Notebook/$docId.sy"
  $clock.Restart()
  do {
    $storage = if (Test-Path -LiteralPath $path -PathType Leaf) { ConvertFrom-Json -AsHashtable ([IO.File]::ReadAllText($path,$utf8)) }
    if ($storage.ID -ceq $docId -and $storage.Children.Count) { break }
    Start-Sleep -Milliseconds 120
  } while ($clock.ElapsedMilliseconds -lt 8000)
  if ($storage.ID -cne $docId) { throw 'Invalid stored fixture root' }
  foreach ($case in $Cases) {
    $filtered = @(if ($case.kind -ceq 'block') {
      $storage.Children | Where-Object { $_.Type -ceq 'NodeMathBlock' -and $_.Children.Where({ $_.Type -ceq 'NodeMathBlockContent' -and $_.Data -ceq $case.source }).Count -eq 1 }
    } else {
      $storage.Children | Where-Object { $_.Type -ceq 'NodeParagraph' -and $_.Children.Where({ $_.Type -ceq 'NodeTextMark' -and $_.TextMarkType -ceq 'inline-math' -and $_.TextMarkInlineMathContent -ceq $case.source }).Count -eq 1 }
    })
    if (@($filtered).Count -ne 1 -or $filtered[0].ID -notmatch '^\d{14}-[a-z0-9]{7}$') { throw "No unique stored $($case.kind) fixture source $($case.source)" }
    $case.id = $filtered[0].ID
  }
  foreach ($id in @($docId) + @($Cases.id | Select-Object -Unique)) {
    [void](Kernel-Call '/api/attr/setBlockAttrs' @{id=$id;attrs=@{'custom-e201-sentinel'=$id}})
  }
  return [ordered]@{id=$docId;notebook=$Notebook;title=$Title;path=$path;cases=$Cases;seed=$Markdown}
}

function New-DocumentModeFixture([string]$Notebook) {
  $block = @('a+b','c+d','\t{x+1}','\traw{#rect(width: 37pt, height: 9pt, fill: red, stroke: none)}')
  $inline = @('e+f','\t{y+2}','\traw{#rect(width: 29pt, height: 7pt, fill: red, stroke: none)}')
  $aSeed = 'Inline: ' + (($inline | ForEach-Object { '$' + $_ + '$' }) -join ' then ') + "`n`n" +
    (($block | ForEach-Object { '$$' + "`n$_`n" + '$$' }) -join "`n`n")
  $a = New-NativeModeDoc $Notebook 'E201-Matrix' $aSeed @(
    @{name='inline';kind='inline';source=$inline[0]}, @{name='inline-math';kind='inline';source=$inline[1];explicit='t-prefix'},
    @{name='inline-raw';kind='inline';source=$inline[2];explicit='raw-prefix';rawSize='29,7'},
    @{name='target';kind='block';source=$block[0]}, @{name='sibling';kind='block';source=$block[1]},
    @{name='block-math';kind='block';source=$block[2];explicit='t-prefix'},
    @{name='block-raw';kind='block';source=$block[3];explicit='raw-prefix';rawSize='37,9'})
  $bSeed = '<!-- typst-math -->' + "`n`n" + '$$' + "`nx+y`n" + '$$' + "`n`nInline: " + '$j+k$' + " and [Reopen matrix fixture](siyuan://blocks/$($a.id))."
  $b = New-NativeModeDoc $Notebook 'E201-Legacy' $bSeed @(@{name='legacy-block';kind='block';source='x+y'},@{name='legacy-inline';kind='inline';source='j+k'})
  $report.fixture = [ordered]@{docs=@($a,$b);allowedModeIds=@($a.id,$a.cases[3].id,$a.cases[5].id);storagePreserved=$false}
  $report.fixture.before = Read-DocumentModeStorage
  return $report.fixture
}

function Read-DocumentModeStorage {
  $items = [ordered]@{}
  foreach ($doc in $report.fixture.docs) {
    $stored = [IO.File]::ReadAllText($doc.path,$utf8)
    $ast = ConvertFrom-Json -AsHashtable $stored
    $patchTargets = @($ast) + @($ast.Children)
    foreach ($block in $patchTargets) {
      if ($block.Properties -and $block.ID -cin $report.fixture.allowedModeIds) {
        [void]$block.Properties.Remove('custom-typstmath'); [void]$block.Properties.Remove('custom-katexmath')
        [void]$block.Properties.Remove('updated')
      }
    }
    $canonical = ConvertTo-Json -InputObject $ast -Depth 60 -Compress
    $items[$doc.id] = [ordered]@{sha256=(Byte-Hash ($utf8.GetBytes($stored)));withoutAllowedModeSha=(Byte-Hash ($utf8.GetBytes($canonical)));attrs=[ordered]@{}}
    foreach ($id in @($doc.id) + @($doc.cases.id | Select-Object -Unique)) {
      $attrs = Kernel-Call '/api/attr/getBlockAttrs' @{id=$id}
      if ($attrs.'custom-e201-sentinel' -cne $id) { throw "Fixture proof sentinel missing: $id" }
      $items[$doc.id].attrs[$id] = $attrs
    }
  }
  return $items
}

function Compare-DocumentModeStorage {
  $f = $report.fixture
  $f.storagePreserved = $true
  foreach ($doc in $f.docs) {
    $prior = $f.before[$doc.id]; $later = $f.after[$doc.id]
    if ($prior.withoutAllowedModeSha -cne $later.withoutAllowedModeSha -or
        ($doc.id -cnotin $f.allowedModeIds -and $prior.sha256 -cne $later.sha256)) { $f.storagePreserved = $false }
  }
}

function Mode-Input([string]$Kind,[string]$Tab='', [string]$Block='', [string]$Action='left') {
  $ev = $report.documentMode
  $clock = [Diagnostics.Stopwatch]::StartNew()
  do {
    $hit = Browser-Eval "window.__e201Mode.target('$Kind','$Tab','$Block')"
    if ($hit.count -eq 1 -and $hit.hit) { break }
    Start-Sleep -Milliseconds 130
  } while ($clock.ElapsedMilliseconds -lt 4300)
  $ev.inputs.Add([ordered]@{phase=$ev.phase;kind=$Kind;tab=$Tab;block=$Block;action=$Action;target=$hit})
  if ($hit.count -ne 1 -or -not $hit.hit) { throw "Missing unobstructed native target $Kind ($($ev.phase))" }
  $xy = @{x=$hit.x;y=$hit.y}
  [void](Call-Cdp 'Input.dispatchMouseEvent' ($xy + @{type='mouseMoved'}))
  if ($Action -cne 'hover') {
    $buttons = if ($Action -ceq 'right') { 2 } else { 1 }
    [void](Call-Cdp 'Input.dispatchMouseEvent' ($xy + @{type='mousePressed';button=$Action;buttons=$buttons;clickCount=1}))
    [void](Call-Cdp 'Input.dispatchMouseEvent' ($xy + @{type='mouseReleased';button=$Action;buttons=0;clickCount=1}))
  }
}

function Mode-Test([string]$Name,[scriptblock]$Action) {
  $ev = $report.documentMode
  $ev.phase = $Name
  $entry = [ordered]@{passed=$false;failure=$null;traceStart=(Browser-Eval 'window.__e201Mode.registryCount()')}
  $ev.routes[$Name]=$entry
  try { & $Action $entry; $entry.passed=$true }
  catch { $entry.failure=$_.Exception.Message; $entry.location=$_.ScriptStackTrace }
  finally {
    $entry.last = Browser-Eval 'window.__e201Mode.snapshot()'
    $entry.traceEnd = Browser-Eval 'window.__e201Mode.registryCount()'
  }
}

function Test-ModeFormula($Row,$Case,[string]$Engine,[string]$Decision='') {
  if (-not $Row -or $Row.source -cne $Case.source -or $Row.storedId -cne $Case.id -or $Row.kind -cne $Case.kind) { return $false }
  if ($Case.explicit) { $Engine='typst'; $Decision=$Case.explicit }
  if ($Engine -ceq 'katex') { return $Row.katex -and -not $Row.svg -and -not $Row.claimed -and -not $Row.diagnostic }
  return $Row.svg -and $Row.claimed -and -not $Row.katex -and -not $Row.diagnostic -and $Row.ink[2] -gt 0 -and $Row.ink[3] -gt 0 -and
    ($Decision -eq '' -or $Row.context.decision -ceq $Decision) -and
    (-not $Case.rawSize -or "$($Row.ink[2]),$($Row.ink[3])" -ceq $Case.rawSize)
}

function Wait-ModeMatrix($Doc,[int]$Views,[string]$Engine,[string]$Decision='', [hashtable]$Overrides=@{}, [int]$Seconds=6) {
  $watch = [Diagnostics.Stopwatch]::StartNew()
  do {
    $s = Browser-Eval 'window.__e201Mode.snapshot()'
    $editors = @($s.editors | Where-Object doc -ceq $Doc.id)
    $misses = [Collections.Generic.List[string]]::new()
    foreach ($editor in $editors) {
      foreach ($case in $Doc.cases) {
        $matches = @($editor.rows | Where-Object source -ceq $case.source)
        $expected = if ($Overrides.ContainsKey($case.name)) { $Overrides[$case.name] } else { @{engine=$Engine;decision=$Decision} }
        if ($matches.Count -ne 1 -or -not (Test-ModeFormula $matches[0] $case $expected.engine $expected.decision)) {
          $misses.Add("$($editor.tab):$($case.name) wanted $($expected.engine)/$($expected.decision)")
        }
      }
    }
    if ($editors.Count -eq $Views -and $misses.Count -eq 0) { return $s }
    Start-Sleep -Milliseconds 150
  } while ($watch.Elapsed.TotalSeconds -lt $Seconds)
  throw "Native rendering mismatch: wanted $Views actual views, saw $($editors.Count); $($misses -join ', ')"
}

function Read-ModeCdpResponse($Row) {
  $body = Call-Cdp 'Network.getResponseBody' @{requestId=$Row.requestId}
  $text = if ($body.base64Encoded) { $utf8.GetString([Convert]::FromBase64String($body.body)) } else { $body.body }
  return ConvertFrom-Json -AsHashtable $text
}

function Test-ModeAttrs($Attrs,[string]$Mode) {
  return $(switch ($Mode) {
    'typst' { $Attrs.'custom-typstmath' -ceq '1' -and -not $Attrs.'custom-katexmath' }
    'katex' { $Attrs.'custom-katexmath' -ceq '1' -and -not $Attrs.'custom-typstmath' }
    'follow' { -not $Attrs.'custom-typstmath' -and -not $Attrs.'custom-katexmath' }
  })
}

function Invoke-ModeMenuChange([string]$Kind,[string]$Tab,[string]$Id,[string]$Target) {
  $ev = $report.documentMode
  $tx = [ordered]@{kind=$Kind;id=$Id;target=$Target;passed=$false;before=(Kernel-Call '/api/attr/getBlockAttrs' @{id=$Id})}
  $ev.transactions[$ev.phase]=$tx
  if ($Kind -ceq 'block') {
    Mode-Input 'formula' $Tab $Id 'hover'
    Mode-Input 'gutter' $Tab $Id
  } else { Mode-Input 'title' $Tab }
  Mode-Input 'plugin' $Tab '' 'hover'
  $menu = "$Kind-$Target"
  $s = Browser-Eval 'window.__e201Mode.snapshot()'
  $startInput = $s.inputs.Count
  $start = $ev.requests.Count
  $menuOrigin = $ev.inputs[-1].target.from
  if (($Kind -ceq 'block' -and ($menuOrigin -cne 'app' -or -not @($s.inputs | Where-Object { $_.kind -ceq 'click' -and $_.key -ceq $Id -and $_.trust }).Count)) -or
      ($Kind -ceq 'doc' -and $menuOrigin -cnotin @('app-title-protyle','app-title-breadcrumb'))) { throw 'Unexpected native plugin submenu origin or missing genuine gutter click' }
  Mode-Input $menu $Tab
  $expectedWrite = -not (Test-ModeAttrs $tx.before $Target)
  $clock = [Diagnostics.Stopwatch]::StartNew()
  do {
    $s = Browser-Eval 'window.__e201Mode.snapshot()'
    $requests = @($ev.requests | Select-Object -Skip $start | Where-Object { $_.id -ceq $Id -and $_.path -like '/api/attr/*' })
    if ($requests.Count -ge $(if ($expectedWrite) { 3 } else { 1 }) -and @($requests | Where-Object { -not $_.finished }).Count -eq 0) { break }
    Start-Sleep -Milliseconds 90
  } while ($clock.ElapsedMilliseconds -lt 5000)
  $tx.kernelAfter = Kernel-Call '/api/attr/getBlockAttrs' @{id=$Id}
  $tx.confirmedInput = @($s.inputs | Select-Object -Skip $startInput | Where-Object { $_.key -ceq $menu -and $_.kind -ceq 'click' -and $_.trust })
  $tx.requests = $requests
  foreach ($request in $requests) {
    if ($request.finished -and $request.status -eq 200) { $request.reply = Read-ModeCdpResponse $request }
  }
  if ($tx.confirmedInput.Count -ne 1 -or -not (Test-ModeAttrs $tx.kernelAfter $Target) -or
      $tx.kernelAfter.'custom-e201-sentinel' -cne $Id -or @($requests | Where-Object { $_.status -ne 200 -or $_.reply.code -ne 0 -or $_.method -cne 'POST' }).Count) {
    throw 'Native click or confirmed kernel get/set/get outcomes do not match'
  }
  $writes = @($ev.requests | Select-Object -Skip $start | Where-Object path -ceq '/api/attr/setBlockAttrs')
  if ($expectedWrite) {
    if (($requests.path -join ',') -cne '/api/attr/getBlockAttrs,/api/attr/setBlockAttrs,/api/attr/getBlockAttrs' -or $writes.Count -ne 1 -or
        $writes[0].id -cne $Id -or $writes[0].attrs.Count -ne 2 -or -not $writes[0].attrs.Contains('custom-typstmath') -or
        -not $writes[0].attrs.Contains('custom-katexmath') -or -not (Test-ModeAttrs $writes[0].attrs $Target) -or
        -not (Test-ModeAttrs ($requests[-1].reply.data.attrs ?? $requests[-1].reply.data) $Target)) { throw 'Mode operation was not a single atomic, two-key, read-back transaction' }
  } elseif (($requests.path -join ',') -cne '/api/attr/getBlockAttrs' -or $writes.Count) { throw 'Idempotent mode menu unexpectedly wrote attrs' }
  $tx.passed=$true
}

function Invoke-DocumentModeNative {
  $ev = $report.documentMode
  $a,$b = $report.fixture.docs
  $source = [IO.File]::ReadAllText($modeProbePath,$utf8)
  $ev.documentScriptId = (Call-Cdp 'Page.addScriptToEvaluateOnNewDocument' @{source=$source}).identifier
  $ev.requestedRegistry = @(Install-RegistryLogpoints)
  $nav = Call-Cdp 'Page.navigate' @{url="$origin$entryPath"}
  if ($nav.errorText -or -not $ev.documentScriptId) { throw 'Document mode fixture navigation or observer failed' }
  $clock = [Diagnostics.Stopwatch]::StartNew()
  do {
    $boot = Browser-Eval 'window.__e201Mode?.snapshot()'
    if ($boot.frontend -ceq 'browser-desktop' -and $boot.layout -and $boot.mode -ceq 'katex-first') { break }
    Start-Sleep -Milliseconds 180
  } while ($clock.ElapsedMilliseconds -lt 30000)
  $ev.boot=$boot
  if (-not $boot.layout -or $boot.href -cne "$origin$entryPath" -or $boot.frontend -cne 'browser-desktop' -or $boot.mode -cne 'katex-first') { throw 'Expected boot with owned KaTeX-first settings' }
  if ($CheckDocumentModeReopen) {
    Open-SurfaceDoc $b.id
    $ev.reopenAnchor = Wait-ModeMatrix $b 1 'typst' 'doc-marker' -Seconds 20
    $anchorTab=@($ev.reopenAnchor.editors | Where-Object doc -ceq $b.id)[0].tab
  }
  Open-SurfaceDoc $a.id
  Mode-Test 'global-katex-follow' { param($x) $x.snapshot=Wait-ModeMatrix $a 1 'katex' -Seconds 20 }
  $tab = @((Browser-Eval 'window.__e201Mode.snapshot()').editors | Where-Object doc -ceq $a.id)[0].tab
  if (-not $tab) { throw 'No original E2-01 native editor' }
  $ev.matrixTab=$tab
  Mode-Test 'global-typst-follow' { param($x)
    [void](Browser-Eval "window.__typstNextRenderMode.set('typst-first')" -Await)
    $x.snapshot=Wait-ModeMatrix $a 1 'typst' 'global-default'
  }
  [void](Browser-Eval "window.__typstNextRenderMode.set('katex-first')" -Await)
  Mode-Test 'doc-force-typst' { param($x) Invoke-ModeMenuChange 'doc' $tab $a.id 'typst'; $x.snapshot=Wait-ModeMatrix $a 1 'typst' 'doc-attribute' }
  Mode-Test 'block-force-katex' { param($x)
    Invoke-ModeMenuChange 'block' $tab $a.cases[3].id 'katex'
    $x.snapshot=Wait-ModeMatrix $a 1 'typst' 'doc-attribute' @{target=@{engine='katex'}}
  }
  if ($CheckDocumentModeReopen) {
    $beforeTab=$tab
    Mode-Test 'reopen-persisted-block-katex' { param($x)
      $target=$a.cases[3]
      $x.kernelBefore=@((Kernel-Call '/api/attr/getBlockAttrs' @{id=$a.id}),(Kernel-Call '/api/attr/getBlockAttrs' @{id=$target.id}))
      if (-not (Test-ModeAttrs $x.kernelBefore[0] 'typst') -or -not (Test-ModeAttrs $x.kernelBefore[1] 'katex')) { throw 'Reopen precondition mismatched confirmed persisted attrs' }
      $x.editorBefore=@((Browser-Eval 'window.__e201Mode.snapshot()').editors | Where-Object tab -ceq $beforeTab)[0]
      $inputStart=(Browser-Eval 'window.__e201Mode.snapshot()').inputs.Count
      Mode-Input 'header-close' $beforeTab
      $watch=[Diagnostics.Stopwatch]::StartNew()
      do {
        $closed=Browser-Eval 'window.__e201Mode.snapshot()'
        if (@($closed.tabs | Where-Object tab -ceq $beforeTab).Count -eq 0 -and @($closed.editors | Where-Object doc -ceq $a.id).Count -eq 0) { break }
        Start-Sleep -Milliseconds 100
      } while ($watch.Elapsed.TotalSeconds -lt 6)
      $x.closed=$closed
      if (@($closed.tabs | Where-Object tab -ceq $beforeTab).Count -or @($closed.editors | Where-Object doc -ceq $a.id).Count) { throw 'Trusted close did not retire the original native tab and editor' }
      Mode-Input 'fixture-link' $anchorTab $a.id
      try { $x.snapshot=Wait-ModeMatrix $a 1 'typst' 'doc-attribute' @{target=@{engine='katex'}} -Seconds 12 }
      finally { $x.kernelAfter=@((Kernel-Call '/api/attr/getBlockAttrs' @{id=$a.id}),(Kernel-Call '/api/attr/getBlockAttrs' @{id=$target.id})) }
      $x.editorAfter=@($x.snapshot.editors | Where-Object doc -ceq $a.id)[0]
      $x.nativeKatex=@($x.editorAfter.rows | Where-Object storedId -ceq $target.id)[0]
      $x.trusted=@($x.snapshot.inputs | Select-Object -Skip $inputStart | Where-Object { $_.kind -ceq 'click' -and $_.trust })
      if ($x.editorAfter.tab -ceq $beforeTab -or $x.editorAfter.root -eq $x.editorBefore.root -or
          $x.nativeKatex.fallback -cne '1' -or -not $x.nativeKatex.nativeText -or
          @($x.trusted | Where-Object key -ceq "close:$beforeTab").Count -ne 1 -or
          @($x.trusted | Where-Object key -ceq "siyuan://blocks/$($a.id)").Count -ne 1 -or
          (ConvertTo-Json -InputObject $x.kernelBefore -Compress -Depth 7) -cne (ConvertTo-Json -InputObject $x.kernelAfter -Compress -Depth 7) -or
          @($ev.requests | Where-Object { $_.phase -ceq $ev.phase -and $_.path -ceq '/api/attr/setBlockAttrs' }).Count) {
        throw 'Reopened native KaTeX did not prove fallback exemption, new view identity, trusted clicks, and immutable attrs'
      }
    }
    $reopened=@((Browser-Eval 'window.__e201Mode.snapshot()').editors | Where-Object doc -ceq $a.id)
    if ($reopened.Count -eq 1) { $tab=$reopened[0].tab }
  }
  Mode-Test 'block-force-typst' { param($x)
    Invoke-ModeMenuChange 'block' $tab $a.cases[3].id 'typst'
    $x.snapshot=Wait-ModeMatrix $a 1 'typst' 'doc-attribute' @{target=@{engine='typst';decision='block-attribute'}}
  }
  Mode-Test 'block-follow-doc' { param($x)
    Invoke-ModeMenuChange 'block' $tab $a.cases[3].id 'follow'
    $x.snapshot=Wait-ModeMatrix $a 1 'typst' 'doc-attribute'
  }
  Mode-Test 'explicit-block-beats-override' { param($x)
    Invoke-ModeMenuChange 'block' $tab $a.cases[5].id 'katex'
    $x.snapshot=Wait-ModeMatrix $a 1 'typst' 'doc-attribute'
  }
  Mode-Test 'explicit-block-reset' { param($x) Invoke-ModeMenuChange 'block' $tab $a.cases[5].id 'follow'; $x.snapshot=Wait-ModeMatrix $a 1 'typst' 'doc-attribute' }
  [void](Browser-Eval "window.__typstNextRenderMode.set('typst-first')" -Await)
  Mode-Test 'doc-force-katex' { param($x) Invoke-ModeMenuChange 'doc' $tab $a.id 'katex'; $x.snapshot=Wait-ModeMatrix $a 1 'katex' }
  Mode-Test 'doc-follow-global' { param($x) Invoke-ModeMenuChange 'doc' $tab $a.id 'follow'; $x.snapshot=Wait-ModeMatrix $a 1 'typst' 'global-default' }
  [void](Browser-Eval "window.__typstNextRenderMode.set('katex-first')" -Await)
  Mode-Test 'legacy-marker' { param($x)
    Open-SurfaceDoc $b.id
    $x.snapshot=Wait-ModeMatrix $b 1 'typst' 'doc-marker'
    if (-not @($x.snapshot.editors | Where-Object doc -ceq $b.id)[0].marker) { throw 'Native head marker DOM witness absent' }
  }
  Mode-Test 'same-doc-native-split' { param($x)
    Mode-Input 'header' $tab
    Mode-Input 'header' $tab '' 'right'
    Mode-Input 'split' '' '' 'hover'
    Mode-Input 'splitLR'
    $x.snapshot=Wait-ModeMatrix $a 2 'katex'
    $editors=@($x.snapshot.editors | Where-Object doc -ceq $a.id)
    $panes=@($x.snapshot.tabs | Where-Object { $_.tab -cin $editors.tab -and $_.title -ceq $a.title -and $_.pane })
    if ($panes.Count -ne 2 -or @($panes.pane | Select-Object -Unique).Count -ne 2 -or @($editors.root | Select-Object -Unique).Count -ne 2 -or
        @($editors.body | Select-Object -Unique).Count -ne 2) { throw 'Did not create distinct native panes with same stored document' }
  }
  $splitSnap = Browser-Eval 'window.__e201Mode.snapshot()'
  $other = @($splitSnap.editors | Where-Object { $_.doc -ceq $a.id -and $_.tab -cne $tab })
  if ($other.Count -eq 1) {
    $right = $other[0].tab
    Mode-Test 'split-block-sync' { param($x)
      Invoke-ModeMenuChange 'block' $right $a.cases[3].id 'typst'
      $x.snapshot=Wait-ModeMatrix $a 2 'katex' '' @{target=@{engine='typst';decision='block-attribute'}}
    }
    Mode-Test 'split-block-reset' { param($x) Invoke-ModeMenuChange 'block' $right $a.cases[3].id 'follow'; $x.snapshot=Wait-ModeMatrix $a 2 'katex' }
    Mode-Test 'split-doc-sync' { param($x) Invoke-ModeMenuChange 'doc' $tab $a.id 'typst'; $x.snapshot=Wait-ModeMatrix $a 2 'typst' 'doc-attribute' }
    Mode-Test 'split-doc-reset' { param($x) Invoke-ModeMenuChange 'doc' $tab $a.id 'follow'; $x.snapshot=Wait-ModeMatrix $a 2 'katex' }
  }
  $ev.registry = Browser-Eval 'window.__e201Mode.registry()'
  $ev.resolvedRegistry = @($resolvedPoints | Where-Object breakpointId -cin $ev.requestedRegistry.breakpointId)
  $ev.registryPassed = -not $ev.registry.overflow -and $ev.requestedRegistry.Count -eq @($ev.resolvedRegistry.breakpointId | Select-Object -Unique).Count -and
    @($ev.registry.rows | Where-Object { $_.stage -ceq 'visible' -and $_.root -ceq $a.id }).Count -gt 1 -and
    @($ev.registry.rows | Where-Object { $_.stage -ceq 'katex-render' -and $_.source -ceq 'a+b' -and $_.detail -ceq 'string' }).Count -gt 1
  $ev.finalPages=@(Get-TabsTargets | Where-Object type -ceq 'page')
  $ev.passed = $ev.routes.Count -eq (16+[int][bool]$CheckDocumentModeReopen) -and @($ev.routes.Values | Where-Object { -not $_.passed }).Count -eq 0 -and $ev.registryPassed -and
    $ev.finalPages.Count -eq 1 -and $ev.finalPages[0].targetId -ceq $ev.pageId
}

function New-SurfaceDoc([string]$Notebook, [string]$Title, [string]$Markdown, [object[]]$Cases) {
  $seed = @{notebook=$Notebook;path="/$Title";markdown=$Markdown;withMath=$true}
  $tries = 0
  do {
    $created = Kernel-Request '/api/filetree/createDocWithMd' $seed
    if ($created.code -eq 0) { break }
    if ($created.data.reason -ne 'indexUnavailable') { throw "Fixture creation failed: $($created.code) $($created.data.reason) $($created.msg)" }
    Start-Sleep -Milliseconds 1000
  } while (++$tries -lt 10)
  if ($created.code -ne 0) { throw 'Fixture document path index did not become ready' }
  $id = if ($created.data -is [string]) { $created.data } else { $created.data.id }
  if ($id -notmatch '^\d{14}-[a-z0-9]{7}$') { throw 'Bad fixture document ID' }
  $watch = [Diagnostics.Stopwatch]::StartNew()
  do {
    $blocks = @(Kernel-Call '/api/query/sql' @{stmt="select id, type, box, content from blocks where root_id = '$id' order by id"})
    if ($blocks.Count -eq (1 + $Cases.Count)) { break }
    Start-Sleep -Milliseconds 250
  } while ($watch.Elapsed.TotalSeconds -lt 8)
  if ($blocks.Count -ne (1 + $Cases.Count) -or @($blocks | Where-Object box -ne $Notebook).Count) { throw 'Unexpected fixture document blocks' }
  foreach ($case in $Cases) {
    $caseMatches = @($blocks | Where-Object type -ceq $case.kind)
    if ($caseMatches.Count -ne 1 -or $caseMatches[0].id -notmatch '^\d{14}-[a-z0-9]{7}$') { throw 'No unique kernel-verified fixture block ID' }
    $case.block = $caseMatches[0].id
    $case.title = $Title
    $case.area = 'editor'
    $case.surface = 'editor'
    $case.docMode = 'editable'
    $case.contextRoot = $id
  }
  $path = Join-Path $ws "data\$Notebook\$id.sy"
  return [ordered]@{id=$id; title=$Title; cases=$Cases; blocks=$blocks; seedMarkdown=$Markdown; syPath=$path;
    beforeSha256=(Get-FileHash -LiteralPath $path).Hash.ToLowerInvariant(); afterSha256=$null}
}

function New-TabsFixture([string]$NotebookB) {
  $notebookA = (Kernel-Call '/api/notebook/createNotebook' @{name='e1-08 synthetic left-hand document'}).notebook.id
  if ($notebookA -notmatch '^\d{14}-[a-z0-9]{7}$' -or $notebookA -ceq $NotebookB) { throw 'Expected separate document-relative fixture roots' }
  $resourceSource = '\traw{#rect(width: int(read("./e108-width.txt")) * 1pt, height: 9pt, fill: red, stroke: none)}'
  $lateSource = '\traw{#rect(width: int(read("./e108-cancel.txt")) * 1pt, height: 6pt, fill: green, stroke: none)}'
  $display = '$$' + "`n$resourceSource`n" + '$$'
  $b = New-SurfaceDoc $NotebookB 'E108-Right' ($display + "`n`nPending " + '$' + $lateSource + '$.') @(
    @{kind='m';source=$resourceSource;isBlock=$true}, @{kind='p';source=$lateSource;isBlock=$false})
  $a = New-SurfaceDoc $notebookA 'E108-Left' ($display + "`n`n[Open right fixture](siyuan://blocks/$($b.id))") @(
    @{kind='m';source=$resourceSource;isBlock=$true}, @{kind='p';source='';isBlock=$false})
  $resources = @(
    @{notebook=$notebookA;name='e108-width.txt';value='37'},
    @{notebook=$NotebookB;name='e108-width.txt';value='79'},
    @{notebook=$NotebookB;name='e108-cancel.txt';value='53'}
  )
  foreach ($resource in $resources) {
    $resource.path = Join-Path $ws "data/$($resource.notebook)/$($resource.name)"
    if (Test-Path -LiteralPath $resource.path) { throw 'Refusing to overwrite fixture resource' }
    [IO.File]::WriteAllText($resource.path, $resource.value, $utf8)
    $resource.sha256 = (Get-FileHash -LiteralPath $resource.path).Hash.ToLowerInvariant()
  }
  return [ordered]@{docs=@($a,$b);resources=$resources;hashesMatch=$false}
}

function Tabs-Input([string]$Name, [string]$Selector, [ValidateSet('left','right','hover')][string]$Action='left') {
  $selectorJson = ConvertTo-Json -Compress -InputObject $Selector
  $watch = [Diagnostics.Stopwatch]::StartNew()
  do {
    $hit = Browser-Eval "window.__e108Tabs.target($selectorJson)"
    if ($hit.count -eq 1 -and $hit.hit) { break }
    Start-Sleep -Milliseconds 120
  } while ($watch.Elapsed.TotalSeconds -lt 6)
  $report.patchedTabs.inputs[$Name] = @{selector=$Selector;action=$Action;hit=$hit}
  if ($hit.count -ne 1 -or -not $hit.hit) { throw "No unique visible native hit target for $Name" }
  $coords = @{x=$hit.x;y=$hit.y}
  [void](Call-Cdp 'Input.dispatchMouseEvent' ($coords + @{type='mouseMoved'}))
  if ($Action -cne 'hover') {
    $buttons = if ($Action -ceq 'right') { 2 } else { 1 }
    [void](Call-Cdp 'Input.dispatchMouseEvent' ($coords + @{type='mousePressed';button=$Action;buttons=$buttons;clickCount=1}))
    [void](Call-Cdp 'Input.dispatchMouseEvent' ($coords + @{type='mouseReleased';button=$Action;buttons=0;clickCount=1}))
  }
}

function Wait-Tabs([string]$Name, [scriptblock]$Success, [int]$Seconds=14) {
  $watch = [Diagnostics.Stopwatch]::StartNew()
  do {
    $s = Browser-Eval 'window.__e108Tabs?.snapshot()'
    $report.patchedTabs.snapshots[$Name] = $s
    if ($s -and (& $Success $s)) { return $s }
    Start-Sleep -Milliseconds 120
  } while ($watch.Elapsed.TotalSeconds -lt $Seconds)
  throw "Native tabs condition not reached: $Name"
}

function Get-TabsTargets {
  # Using the browser socket (not the page-scoped target listing) is necessary
  # to enumerate dedicated Workers and rule out a second browser page.
  $metadata = Invoke-RestMethod -Uri "$debugOrigin/json/version" -TimeoutSec 5 -NoProxy
  $uri = [uri]$metadata.webSocketDebuggerUrl
  if ($uri.Host -cne '127.0.0.1' -or $uri.Port -ne $DebugPort -or $uri.AbsolutePath -cnotlike '/devtools/browser/*') { throw 'Unexpected browser CDP endpoint' }
  $socket = [Net.WebSockets.ClientWebSocket]::new()
  $buffer = [byte[]]::new(65536)
  $alerts = [Collections.Generic.List[string]]::new()
  $resolvedPoints = [Collections.Generic.List[object]]::new()
  try {
    $timeout = [Threading.CancellationTokenSource]::new(5000)
    try { $socket.ConnectAsync($uri,$timeout.Token).GetAwaiter().GetResult() | Out-Null } finally { $timeout.Dispose() }
    return @((Call-Cdp 'Target.getTargets' @{filter=@(@{type='worker';exclude=$false},@{type='page';exclude=$false})}).targetInfos)
  } finally { $socket.Dispose() }
}

function Get-TabsWorkerTargets {
  $targetEvents = $report.patchedTabs.targetEvents
  $detached = @($targetEvents | Where-Object method -ceq 'Target.detachedFromTarget' | ForEach-Object { $_.params.sessionId })
  return @($targetEvents | Where-Object { $_.method -ceq 'Target.attachedToTarget' -and $_.params.sessionId -cnotin $detached -and
    $_.params.targetInfo.type -ceq 'worker' } |
    ForEach-Object { $_.params })
}

function Test-TabsResource($row, $case, [int]$Width) {
  return $row -and $row.block -ceq $case.block -and $row.source -ceq $case.source -and $row.svg -and
    $row.key -clike 'math-resources/v1:*' -and ($row.svgBounds -join ',') -ceq "0,0,$Width,9" -and ($row.ink -join ',') -ceq "0,0,$Width,9" -and -not $row.katex
}

function Install-TabsCacheLogpoint {
  # Confirm-DiagnosticNativeCapture has already compared this script to the installed bytes.
  $scriptId = @($pluginScripts.Values)[0].scriptId
  $text = (Call-Cdp 'Debugger.getScriptSource' @{scriptId=$scriptId}).scriptSource
  $site = Find-TraceSite $text '\basync compileSvg\([^\r\n()]*\)\s*\{\s*'
  $offset = $site.Index + $site.Length
  $lines = $text.Substring(0,$offset).Split("`n")
  $location = @{scriptId=$scriptId;lineNumber=$lines.Length-1;columnNumber=$lines[-1].Length}
  $condition = '(globalThis.__e108Tabs.hitService(), false)'
  $bp = Call-Cdp 'Debugger.setBreakpoint' @{location=$location;condition=$condition}
  $report.patchedTabs.cacheLogpoint = @{requested=$location;actual=$bp.actualLocation;id=$bp.breakpointId;condition=$condition}
  $firstStatement = $text.IndexOf(';',$offset)
  if (-not $bp.breakpointId -or $bp.actualLocation.scriptId -cne $scriptId -or $bp.actualLocation.lineNumber -ne $location.lineNumber -or
      $bp.actualLocation.columnNumber -lt $location.columnNumber -or $firstStatement -lt $offset -or
      $bp.actualLocation.columnNumber -gt ($location.columnNumber+$firstStatement-$offset)) { throw 'Cache service logpoint failed to resolve inside the first executable statement' }
  return $bp.breakpointId
}

function Invoke-PatchedTabs {
  $ev = $report.patchedTabs
  $a, $b = $report.fixture.docs
  $ev.documentScriptId = (Call-Cdp 'Page.addScriptToEvaluateOnNewDocument' @{source=[IO.File]::ReadAllText($tabsProbePath,$utf8)}).identifier
  if (-not $ev.documentScriptId) { throw 'No document-start Worker observer' }
  Install-DiagnosticNativeCapture $ev '__e108Tabs'
  [void](Call-Cdp 'Target.setAutoAttach' @{autoAttach=$true;waitForDebuggerOnStart=$false;flatten=$true;filter=@(@{type='worker';exclude=$false})})
  $nav = Call-Cdp 'Page.navigate' @{url="$origin$entryPath"}
  if ($nav.errorText) { throw "Native Web navigation failed: $($nav.errorText)" }
  $ev.boot = Wait-Tabs 'boot' { param($s) $s.href -ceq "$origin$entryPath" -and $s.frontend -ceq 'browser-desktop' -and $s.mode -ceq 'typst-first' -and $s.live.style } 35
  Confirm-DiagnosticNativeCapture $ev '__e108Tabs'
  Open-SurfaceDoc $a.id
  $one = Wait-Tabs 'one-real-editor' { param($s) $s.editors.Count -eq 1 -and $s.editors[0].doc -ceq $a.id -and (Test-TabsResource $s.editors[0].rows[0] $a.cases[0] 37) }
  $left = $one.editors[0]
  $header = ".layout-tab-bar [data-type='tab-header'][data-id='$($left.tab)']"
  Tabs-Input 'original-tab-contextmenu' $header 'right'
  Tabs-Input 'native-split-submenu' '.b3-menu [data-id="split"]' 'hover'
  Tabs-Input 'native-split-right' '.b3-menu [data-id="splitLR"]'
  $same = Wait-Tabs 'two-real-editors-same-doc' {
    param($s) $s.editors.Count -eq 2 -and @($s.editors | Where-Object { $_.doc -ceq $a.id -and (Test-TabsResource $_.rows[0] $a.cases[0] 37) }).Count -eq 2
  }
  $sameLeft,$right = @($same.editors | Sort-Object { $_.box.x })
  $ev.identities = [ordered]@{left=$sameLeft;rightCopy=$right}
  if ($sameLeft.root -ne $left.root -or $sameLeft.tab -cne $left.tab -or $sameLeft.rows[0].node -ne $left.rows[0].node -or
      $right.root -eq $left.root -or $right.tab -ceq $left.tab -or $right.panel -eq $left.panel -or $right.rows[0].node -eq $left.rows[0].node -or
      $right.rows[0].key -cne $left.rows[0].key -or $right.box.x -lt ($sameLeft.box.x + $sameLeft.box.width - 2) -or
      @($same.tabs | Where-Object { $_.id -cin @($sameLeft.tab,$right.tab) -and $_.doc -ceq $a.id -and $_.pane }).Count -ne 2 -or
      @($same.tabs | Where-Object id -cin @($sameLeft.tab,$right.tab) | Select-Object -ExpandProperty pane -Unique).Count -ne 2 -or
      @($same.inputs | Where-Object { $_.kind -ceq 'contextmenu' -and $_.key -ceq $left.tab -and $_.trusted }).Count -ne 1 -or
      @($same.inputs | Where-Object { $_.kind -ceq 'click' -and $_.key -ceq 'splitLR' -and $_.trusted }).Count -ne 1) { throw 'Native same-doc identities, visible split geometry or trusted split input did not match' }
  $ev.sameDocumentPassed = $true
  try {
    $breakpoint = Install-TabsCacheLogpoint
    $tabJson = ConvertTo-Json -Compress -InputObject @($left.tab,$right.tab)
    $ev.cache = (Call-Cdp 'Runtime.evaluate' @{expression="window.__e108Tabs.cacheOrder($tabJson)";awaitPromise=$true;returnByValue=$true} 90000).result.value
  } catch { $ev.cacheFailure = $_.Exception.Message }
  finally { if ($breakpoint) { [void](Call-Cdp 'Debugger.removeBreakpoint' @{breakpointId=$breakpoint}) } }
  $rightPanel = ".layout-tab-container > [data-id='$($right.tab)']"
  $link = "$rightPanel [data-href='siyuan://blocks/$($b.id)']"
  if (-not (Browser-Eval "window.__e108Tabs.arm('tab-close','e108-cancel.txt')")) { throw 'Could not arm real Worker reply hold' }
  Tabs-Input 'open-right-document-in-native-editor' $link
  $cross = Wait-Tabs 'two-real-editors-cross-doc' {
    param($s) $s.editors.Count -eq 2 -and @($s.editors | Where-Object { $_.root -eq $left.root -and (Test-TabsResource $_.rows[0] $a.cases[0] 37) }).Count -eq 1 -and
      @($s.editors | Where-Object { $_.doc -ceq $b.id -and (Test-TabsResource $_.rows[0] $b.cases[0] 79) }).Count -eq 1
  }
  $bView = @($cross.editors | Where-Object doc -ceq $b.id)[0]
  $ev.identities.crossRight = $bView
  $ev.activeWorkerTargets = @(Get-TabsWorkerTargets)
  $ev.activeBrowserTargets = @(Get-TabsTargets)
  $resourceRows = @(Browser-Eval 'window.__e108Tabs.worker()' | Where-Object { $_.kind -ceq 'compile' -and $_.source -clike '*e108-width.txt*' })
  $ev.resourceCompiles = $resourceRows
  if ($bView.root -in @($left.root,$right.root) -or $bView.tab -in @($left.tab,$right.tab) -or $bView.rows[0].node -in @($left.rows[0].node,$right.rows[0].node) -or
      $bView.rows[0].key -ceq $left.rows[0].key -or $bView.box.x -lt ($sameLeft.box.x + $sameLeft.box.width - 2) -or
      $ev.activeWorkerTargets.Count -ne 1 -or $ev.activeWorkerTargets[0].waitingForDebugger -or
      $ev.activeWorkerTargets[0].targetInfo.url -cne "$origin${pluginRoute}typst-worker.mjs" -or $ev.activeWorkerTargets[0].targetInfo.parentId -cne $ev.pageId -or
      @($ev.activeBrowserTargets | Where-Object type -ceq 'page').Count -ne 1 -or
      @($cross.tabs | Where-Object { $_.doc -ceq $b.id -and $_.id -ceq $bView.tab }).Count -ne 1 -or
      $resourceRows.Count -ne 2 -or $resourceRows[0].actor -ne $resourceRows[1].actor -or
      @($resourceRows | Where-Object { $_.resources.Count -ne 1 -or $_.resources[0].virtualPath -cne '/project/e108-width.txt' }).Count -or
      $resourceRows[0].resources[0].sha256 -cne $report.fixture.resources[0].sha256 -or $resourceRows[1].resources[0].sha256 -cne $report.fixture.resources[1].sha256 -or
      @($cross.inputs | Where-Object { $_.kind -ceq 'click' -and $_.key -ceq "siyuan://blocks/$($b.id)" -and $_.trusted }).Count -ne 1) {
    throw 'Native cross-doc identity, distinct resource geometry/digests or shared Worker mismatch'
  }
  $ev.crossDocumentPassed = $true
  $held = Wait-TabsWorker 'hold' 'tab-close'
  $ev.heldClose = $held
  if (-not $held.trusted -or $held.outcome -cne 'success' -or $held.svgBytes -le 0 -or $held.viewBox.width -ne 53 -or $held.viewBox.height -ne 6) {
    throw 'No trusted successful reply with exact pending resource geometry was held for close'
  }
  $close = ".layout-tab-bar [data-type='tab-header'][data-id='$($bView.tab)'] .item__close"
  Tabs-Input 'close-pending-native-tab' $close
  $cancel = Wait-TabsWorker 'cancel' '' $held.tuple
  $ev.cancel = $cancel
  [void](Browser-Eval "window.__e108Tabs.release('tab-close')")
  $restored = Wait-Tabs 'native-close-restores-same-doc' { param($s) $s.editors.Count -eq 2 -and
    @($s.editors | Where-Object { $_.root -in @($left.root,$right.root) -and (Test-TabsResource $_.rows[0] $a.cases[0] 37) }).Count -eq 2 -and
    @($s.tabs | Where-Object id -ceq $bView.tab).Count -eq 0 }
  if ($cancel.actor -ne $held.actor -or $cancel.seq -le $held.seq -or
      @($restored.inputs | Where-Object { $_.kind -ceq 'click' -and $_.key -ceq 'tab-close' -and $_.trusted }).Count -ne 1) { throw 'Native close did not cancel the exact held real Worker job' }
  $ev.cancellationPassed = $true

  $off = Kernel-Call '/api/petal/setPetalEnabled' @{packageName=$pluginName;enabled=$false}
  $ev.nativeDisable = @{name=$off.name;enabled=$off.enabled}
  if ($off.name -cne $pluginName -or $off.enabled -ne $false) { throw 'Native fixture plugin disable failed' }
  $disabled = Wait-Tabs 'native-disable-both-visible-editors' { param($s) $null -eq $s.mode -and -not $s.live.style -and $s.live.marks -eq 0 -and $s.editors.Count -eq 2 }
  $events = @(Browser-Eval 'window.__e108Tabs.worker()')
  $ev.retiredWorkerTargets = @(Get-TabsWorkerTargets)
  $ev.browserTargets = @(Get-TabsTargets)
  if ($ev.retiredWorkerTargets.Count -or $ev.browserTargets.Count -ne 1 -or $ev.browserTargets[0].type -cne 'page' -or $ev.browserTargets[0].targetId -cne $ev.pageId -or
      @($events | Where-Object { $_.kind -ceq 'terminate' -and $_.actor -eq $held.actor -and $_.replyListeners -eq 0 }).Count -ne 1 -or
      @($disabled.editors | Where-Object root -in @($left.root,$right.root)).Count -ne 2) { throw 'Worker/listener/target or mounted native identity residue after disable' }
  $ev.unloadPassed = $true
  $ev.cachePassed = ($ev.cache.passed -eq $true -and $ev.cache.stages.Count -eq 24 -and $ev.cache.theme.Count -eq 3)
  if (-not $ev.cachePassed) { throw "E1-08 cache-order exercise failed: $($ev.cacheFailure ?? $ev.cache.error)" }
  $ev.passed = $true
}

function Wait-TabsWorker([string]$Kind,[string]$Label='', [string]$Tuple='') {
  $watch = [Diagnostics.Stopwatch]::StartNew()
  do {
    $matches = @(Browser-Eval 'window.__e108Tabs.worker()' | Where-Object { $_.kind -ceq $Kind -and (-not $Label -or $_.label -ceq $Label) -and (-not $Tuple -or $_.tuple -ceq $Tuple) })
    if ($matches.Count -eq 1) { return $matches[0] }
    Start-Sleep -Milliseconds 80
  } while ($watch.Elapsed.TotalSeconds -lt 10)
  throw "Expected one real Worker $Kind event for $Label / $Tuple"
}

$report = [ordered]@{version=$null; loopback=$false; workspaceVerified=$false; hashes=$hashes; fixture=$null; rendered=$null; failure=$null; cleanup=@{browser=$null;kernel=$null}}
if ($ExactE108DocCandidate) {
  $report.docsStageReplay = [ordered]@{candidate='H';artifactRoot=$ArtifactRoot;expectedZipSha256=$exactE108DocZip;
    expectedIndexSha256=$exactE108Entry;gateSha256=(Get-FileHash -LiteralPath $PSCommandPath).Hash.ToLowerInvariant();
    origin=$origin;debugOrigin=$debugOrigin;installedAndServed=[ordered]@{}}
}
if ($CheckPresetRefresh) { $report.presetRefresh = [ordered]@{save=$null; after=$null; targetTrace=@(); passed=$false; failure=$null} }
if ($CheckExportAging) {
  $report.exportAging = [ordered]@{documentScriptId=$null; hooks=$null; schedulerLogpoint=$null; result=$null; passed=$false; failure=$null}
}
if ($CheckDiagnosticWorkflow) {
  $diagnosticProbePath = Join-Path $PSScriptRoot 'probe-e1-05-diagnostic-workflow.js'
  $report.diagnosticWorkflow = [ordered]@{
    gateSha256=(Get-FileHash -LiteralPath $PSCommandPath).Hash.ToLowerInvariant()
    probeSha256=(Get-FileHash -LiteralPath $diagnosticProbePath).Hash.ToLowerInvariant()
    documentScriptId=$null; nativeCapture=$null; markerNetworkBlocked=$false; markerRequests=@(); result=$null; passed=$false; failure=$null
  }
}
if ($CheckPatchedSurfaces) {
  $surfaceProbePath = Join-Path $PSScriptRoot 'probe-e1-06-patched-surfaces.js'
  $report.patchedSurfaces = [ordered]@{
    origin=$origin; debugOrigin=$debugOrigin; runRoot=$RunRoot; cacheDisabled=$true;
    artifactRoot=$ArtifactRoot; expectedPackageSha256=$surfacePackageIdentity; stagedCandidate=$stagedPatchedCandidate; exactE108Root=[bool]$ExactE108Root;
    gateSha256=(Get-FileHash -LiteralPath $PSCommandPath).Hash.ToLowerInvariant();
    probeSha256=(Get-FileHash -LiteralPath $surfaceProbePath).Hash.ToLowerInvariant();
    phase=$null; requests=[Collections.Generic.List[object]]::new(); snapshots=[ordered]@{}; inputs=[ordered]@{};
    startup=[ordered]@{}; settings=[ordered]@{}; tabEntries=[ordered]@{}; editorAndTabsPassed=$false; modeRoundtripPassed=$false;
    popup=[ordered]@{passed=$false;failure=$null}; preview=[ordered]@{passed=$false;failure=$null}; pureKatex=[ordered]@{passed=$false}
    nativeUnload=[ordered]@{requested=$extendedPatchedSurfaces;passed=$false;failure=$null}
  }
}
if ($CheckDocumentExport) {
  $documentProbePath = Join-Path $PSScriptRoot 'probe-e1-07-native-export.js'
  $report.documentExport = [ordered]@{origin=$origin;debugOrigin=$debugOrigin;runRoot=$RunRoot;artifactRoot=$ArtifactRoot;
    largeMode=[bool]$LargeDocumentExport; uniqueMode=[bool]$UniqueDocumentExport; expectedPackageSha256=$(if ($UniqueDocumentExport) {$exactE108ModeZip} else {$ExpectedPatchedZipSha256}); gateSha256=(Get-FileHash -LiteralPath $PSCommandPath).Hash.ToLowerInvariant();
    probeSha256=(Get-FileHash -LiteralPath $documentProbePath).Hash.ToLowerInvariant(); phase=$null; passed=$false;
    inputs=[Collections.Generic.List[object]]::new(); requests=[Collections.Generic.List[object]]::new(); requestById=@{};
    downloadEvents=[Collections.Generic.List[object]]::new(); artifacts=[ordered]@{}; ready=[ordered]@{}}
}
if ($CheckPatchedTabs) {
  $tabsProbePath = Join-Path $PSScriptRoot 'probe-e1-08-patched-tabs.js'
  $report.patchedTabs = [ordered]@{origin=$origin;debugOrigin=$debugOrigin;artifactRoot=$ArtifactRoot;runRoot=$RunRoot;
    gateSha256=(Get-FileHash -LiteralPath $PSCommandPath).Hash.ToLowerInvariant();
    probeSha256=(Get-FileHash -LiteralPath $tabsProbePath).Hash.ToLowerInvariant(); snapshots=[ordered]@{};inputs=[ordered]@{};
    targetEvents=[Collections.Generic.List[object]]::new();
    sameDocumentPassed=$false;crossDocumentPassed=$false;cancellationPassed=$false;unloadPassed=$false;passed=$false}
}
if ($CheckDocumentModeNative) {
  $modeProbePath = Join-Path $PSScriptRoot 'probe-e2-01-document-mode.js'
  $report.documentMode = [ordered]@{artifactRoot=$ArtifactRoot;origin=$origin;debugOrigin=$debugOrigin;expectedPackageSha256=$ExpectedPatchedZipSha256;
    expectedEntrySha256=$ExpectedDocumentModeEntrySha256;gateSha256=(Get-FileHash -LiteralPath $PSCommandPath).Hash.ToLowerInvariant();
    probeSha256=(Get-FileHash -LiteralPath $modeProbePath).Hash.ToLowerInvariant();phase='boot';passed=$false;
    routes=[ordered]@{};transactions=[ordered]@{};inputs=[Collections.Generic.List[object]]::new();
    requests=[Collections.Generic.List[object]]::new();requestById=@{}}
}
$kernel = $browser = $socket = $fixtureProxy = $null
if ($CheckAssetPrefix) {
  $fixtureNodeLauncher = (Get-Command -Name $NodeExe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
  # Some Windows installations put a Node version-manager shim on PATH. Launch
  # the actual executable to bind listener ownership to the exact spawned PID.
  $fixtureNode = [string](& $fixtureNodeLauncher -p 'process.execPath')
  if ($LASTEXITCODE -ne 0 -or $fixtureNode -notmatch '^[A-Za-z]:\\.+\\node\.exe$' -or -not (Test-Path -LiteralPath $fixtureNode -PathType Leaf)) {
    throw 'Cannot resolve the actual Windows Node runtime for the fixture proxy'
  }
  $proxyScript = Join-Path $PSScriptRoot 'e1-04-asset-prefix-proxy.mjs'
  $proxyLog = Join-Path $RunRoot 'asset-proxy.jsonl'
  $negativeToken = [Guid]::NewGuid().ToString('N')
  $report.assetPrefix = [ordered]@{prefix=$assetPrefix; browserOrigin=$origin; kernelOrigin=$kernelOrigin;
    proxySha256=(Get-FileHash -LiteralPath $proxyScript).Hash.ToLowerInvariant();
    nodeSha256=(Get-FileHash -LiteralPath $fixtureNode).Hash.ToLowerInvariant();
    gateSha256=(Get-FileHash -LiteralPath $PSCommandPath).Hash.ToLowerInvariant();
    nativeEntryFileSha256=(Get-FileHash -LiteralPath $entryHtml).Hash.ToLowerInvariant(); frozenEntrySha256=$null;
    negativeProbes=@(); requests=@(); observedAssetCount=0; passed=$false}
  $report.cleanup.proxy = $null
}
New-Item -ItemType Directory -Path $RunRoot | Out-Null
$ws = New-RunDirectory 'ws'
$homeDir = New-RunDirectory 'home'
$tempDir = New-RunDirectory 'temp'
$profile = New-RunDirectory 'browser'
try {
  $kernel = Start-OwnedProcess $exe @('serve','--wd',$app,'--workspace',$ws,'--home-dir',$homeDir,'--port',"$Port",'--fixed-port=false','--mode','prod','--lang','en') $true
  $kernelOut = $kernel.StandardOutput.ReadToEndAsync()
  $kernelErr = $kernel.StandardError.ReadToEndAsync()
  $clock = [Diagnostics.Stopwatch]::StartNew()
  do {
    if ($kernel.HasExited) { throw "Frozen kernel exited: $($kernel.ExitCode)" }
    if (Assert-LoopbackListener $kernel.Id $Port) {
      try { $boot = Kernel-Call '/api/system/bootProgress' } catch { $boot = $null }
      if ($boot.progress -eq 100) { break }
    }
    Start-Sleep -Milliseconds 350
  } while ($clock.ElapsedMilliseconds -lt 90000)
  if ($boot.progress -ne 100) { throw 'Kernel did not reach ready' }
  $report.loopback = $true
  $report.version = Kernel-Call '/api/system/version'
  $info = Kernel-Call '/api/system/getWorkspaceInfo' @{}
  if ($report.version -ne '3.8.10' -or [IO.Path]::GetFullPath($info.workspaceDir) -ine $ws) { throw 'Unexpected fixture host version or workspace' }
  $report.workspaceVerified = $true
  if ((Http-Hash "/stage/build/desktop/$bundleName") -cne $hashes.frontend) { throw 'Served frontend hash mismatch' }

  $install = Join-Path $ws "data\plugins\$pluginName"
  $archive = Join-Path $ArtifactRoot 'package.zip'
  Expand-Archive -LiteralPath $archive -DestinationPath $install
  if ($CheckDocumentModeNative -and (Get-FileHash -LiteralPath $archive).Hash.ToLowerInvariant() -cne $ExpectedPatchedZipSha256) { throw 'E2-01 stage archive changed during installation' }
  if ($ExactE108DocCandidate -and (Get-FileHash -LiteralPath $archive).Hash.ToLowerInvariant() -cne $exactE108DocZip) {
    throw 'E1-08 docs stage archive changed during installation'
  }
  $identityFiles = @('index.js','typst-worker.mjs')
  if ($CheckDiagnosticWorkflow -or $CheckPatchedSurfaces -or $CheckDocumentExport -or $CheckPatchedTabs -or $ExactE108DocCandidate -or $CheckDocumentModeNative) { $identityFiles += $compilerAsset }
  foreach ($file in $identityFiles) {
    $installedSha = (Get-FileHash -LiteralPath (Join-Path $install $file)).Hash.ToLowerInvariant()
    $servedSha = Http-Hash "/plugins/$pluginName/$file"
    if ($installedSha -cne $hashes[$file] -or $servedSha -cne $hashes[$file]) { throw "Installed/served plugin hash mismatch: $file" }
    if ($ExactE108DocCandidate) { $report.docsStageReplay.installedAndServed[$file] = [ordered]@{installedSha256=$installedSha;servedSha256=$servedSha} }
  }
  $store = (New-Item -ItemType Directory -Force -Path (Join-Path $ws "data\storage\petal\$pluginName")).FullName
  $settings = if ($CheckDocumentModeNative) { '{"mode":"katex-first","fixtureSentinel":"e201-preserve"}' } elseif ($CheckDocumentExport) { '{"mode":"katex-first","fixtureSentinel":"e107-preserve"}' } elseif ($CheckPatchedSurfaces) { '{"mode":"typst-first","fixtureSentinel":"e106-preserve"}' } else { '{"mode":"typst-first"}' }
  [IO.File]::WriteAllText((Join-Path $store 'settings.json'), $settings, $utf8)
  # A missing preset file is the host's ambiguous empty-string sentinel. This gate
  # verifies updates of a known valid existing file, not E3-01 first-use storage.
  if ($CheckPresetRefresh) {
    [IO.File]::WriteAllText((Join-Path $store 'presets.json'), '{"version":3,"layers":{},"scoped":[]}', $utf8)
  }
  # Normal marketplace opt-in, only in the verified empty fixture where the pinned package is the sole plugin.
  $bazaar = Kernel-Call '/api/setting/setBazaar' @{trust=$true}
  if ($bazaar.trust -ne $true) { throw 'Fixture marketplace opt-in was not persisted by the host' }
  $enabled = Kernel-Call '/api/petal/setPetalEnabled' @{packageName=$pluginName; enabled=$true}
  if ($enabled.name -ne $pluginName -or $enabled.enabled -ne $true) { throw 'Failed to enable the fixture plugin' }
  $loadable = @(Kernel-Call '/api/petal/loadPetals' @{frontend='browser-desktop';names=@($pluginName)})
  $report.pluginListed = (@($loadable | Where-Object { $_.name -eq $pluginName -and $_.enabled -and $_.js }).Count -eq 1)
  if (-not $report.pluginListed) { throw 'Enabled fixture plugin is not served to browser-desktop' }

  $notebookName = if ($CheckDocumentModeNative) { 'E2-01 owned native modes' } elseif ($CheckPatchedTabs) { 'e1-08 synthetic right-hand document' } elseif ($CheckDocumentExport) { 'e1-07 synthetic document export' } elseif ($CheckPatchedSurfaces) { 'e1-06 synthetic surfaces' } else { 'e1-01 synthetic registry' }
  $notebook = (Kernel-Call '/api/notebook/createNotebook' @{name=$notebookName}).notebook.id
  if ($notebook -notmatch '^\d{14}-[a-z0-9]{7}$') { throw 'Bad fixture notebook ID' }
  if ($CheckDocumentModeNative) {
    $report.fixture = New-DocumentModeFixture $notebook
  } elseif ($CheckPatchedTabs) {
    $report.fixture = New-TabsFixture $notebook
    $report.fixture.settings = @{path=(Join-Path $store 'settings.json')}
    $report.fixture.settings.sha256 = (Get-FileHash -LiteralPath $report.fixture.settings.path).Hash.ToLowerInvariant()
  } elseif ($CheckPatchedSurfaces) {
    $bMarkdown = @'
$$
s+t
$$
'@
    $b = New-SurfaceDoc $notebook 'Registry-B' $bMarkdown @(@{kind='m';source='s+t';isBlock=$true})
    $aMarkdown = @'
Inline before $a+b$ and after. [Popup target](siyuan://blocks/B_TARGET)

$$
c+d
$$

| Left | Math |
| ---- | ---- |
| Cell | $u+v$ |
'@
    $a = New-SurfaceDoc $notebook 'Registry-A' ($aMarkdown.Replace('B_TARGET',$b.cases[0].block)) @(
      @{kind='p';source='a+b';isBlock=$false}, @{kind='m';source='c+d';isBlock=$true}, @{kind='t';source='u+v';isBlock=$false;cell='TD'}
    )
    $report.fixture = [ordered]@{notebook=$notebook;docs=@($a,$b);hashesMatch=$false}
  } elseif ($CheckDocumentExport) {
    $report.fixture = New-DocumentExportFixture $notebook
    $report.fixture.settingsPath = Join-Path $store 'settings.json'
    $report.fixture.settingsSha256 = (Get-FileHash -LiteralPath $report.fixture.settingsPath).Hash.ToLowerInvariant()
  } else {
  $markdown = @'
$$
\t{ a+b }
$$

$$
\frac{1}{2}
$$
'@
  $seed = @{notebook=$notebook; path='/Registry'; markdown=$markdown; withMath=$true}
  $tries = 0
  do {
    $created = Kernel-Request '/api/filetree/createDocWithMd' $seed
    if ($created.code -eq 0) { break }
    # Only the explicit clean-path-index refusal is retryable, never an unknown write outcome.
    if ($created.data.reason -ne 'indexUnavailable') { throw "Fixture creation failed: $($created.code) $($created.data.reason) $($created.msg)" }
    Start-Sleep -Milliseconds 1000
  } while (++$tries -lt 10)
  if ($created.code -ne 0) { throw 'Fixture document path index did not become ready' }
  $doc = if ($created.data -is [string]) { $created.data } else { $created.data.id }
  if ($doc -notmatch '^\d{14}-[a-z0-9]{7}$') { throw 'Bad fixture document ID' }
  $clock.Restart()
  do {
    $blocks = @(Get-MathIDs $doc)
    if ($blocks.Count -eq 3) { break }
    Start-Sleep -Milliseconds 250
  } while ($clock.ElapsedMilliseconds -lt 8000)
  if ($blocks.Count -ne 3 -or @($blocks | Where-Object box -ne $notebook).Count) { throw 'Fixture blocks could not be verified' }
  foreach ($block in $blocks) { [void](Kernel-Call '/api/attr/setBlockAttrs' @{id=$block.id;attrs=@{'custom-e1-01-registry'=$block.id}}) }
  $before = @(Snapshot $doc)
  if (@($before | Where-Object {$_.attrs.'custom-e1-01-registry' -ne $_.id}).Count) { throw 'Missing fixture attribute readback' }
  $report.fixture = [ordered]@{docId=$doc; notebook=$notebook; before=$before; after=$null; snapshotsMatch=$false}
  if ($CheckDiagnosticWorkflow) {
    # This fresh document was created directly under the notebook root, with verified IDs.
    $storedDoc = Join-Path $ws "data\$notebook\$doc.sy"
    # Attr API readback and filesystem flush need not be simultaneous. Hash the
    # same bytes that contain all three fixture attribute writes, not an older save.
    $clock.Restart()
    do {
      $storedBytes = if (Test-Path -LiteralPath $storedDoc -PathType Leaf) { ,[IO.File]::ReadAllBytes($storedDoc) } else { $null }
      $markerCount = if ($null -ne $storedBytes) { [regex]::Matches($utf8.GetString($storedBytes), '"custom-e1-01-registry"\s*:').Count } else { 0 }
      if ($markerCount -eq $before.Count) { break }
      Start-Sleep -Milliseconds 250
    } while ($clock.ElapsedMilliseconds -lt 8000)
    if ($markerCount -ne $before.Count) { throw 'Stored fixture document does not contain all fixture attributes' }
    $report.fixture.bytes = [ordered]@{beforeSha256=(Byte-Hash $storedBytes); afterSha256=$null; hashesMatch=$false}
  }
  }

  if ($CheckAssetPrefix) {
    $wantedPrefixAssets = Get-ExpectedPrefixAssets $install
    $report.assetPrefix.frozenEntrySha256 = Http-Hash $entryPath
    $fixtureProxy = Start-OwnedProcess $fixtureNode @($proxyScript, "$ProxyPort", "$Port", $proxyLog, $negativeToken) $true
    $proxyOut = $fixtureProxy.StandardOutput.ReadToEndAsync()
    $proxyErr = $fixtureProxy.StandardError.ReadToEndAsync()
    $clock.Restart()
    do {
      if ($fixtureProxy.HasExited) { throw "Fixture proxy exited: $($fixtureProxy.ExitCode)" }
      if (Assert-LoopbackListener $fixtureProxy.Id $ProxyPort) { break }
      Start-Sleep -Milliseconds 200
    } while ($clock.ElapsedMilliseconds -lt 10000)
    if (-not (Assert-LoopbackListener $fixtureProxy.Id $ProxyPort)) { throw 'Proxy listener is not owned by fixture Node' }
    Invoke-AssetNegativeProbes
  }
  $additionalChromeArgs = @(if ($CheckPatchedTabs -or $CheckDocumentModeNative) { '--window-size=1440,1000' })
  $browser = Start-OwnedProcess $ChromeExe ($additionalChromeArgs + @('--headless=new',"--remote-debugging-port=$DebugPort","--user-data-dir=$profile",'--disable-background-networking','--disable-extensions','--disable-gpu','--no-first-run','--no-default-browser-check','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost','about:blank')) $false
  $clock.Restart()
  do {
    if ($browser.HasExited) { throw 'Fixture Chrome exited during startup' }
    if (Assert-LoopbackListener $browser.Id $DebugPort) { break }
    Start-Sleep -Milliseconds 250
  } while ($clock.ElapsedMilliseconds -lt 12000)
  if (-not (Assert-LoopbackListener $browser.Id $DebugPort)) { throw 'CDP listener is not owned by fixture Chrome' }
  $cdp = $null
  try {
    if ($CheckPatchedTabs -or $ExactE108Root -or $UniqueDocumentExport -or $ExactE108DocCandidate -or $CheckDocumentModeNative) {
      $initialTargets = Invoke-RestMethod -Uri "$debugOrigin/json/list" -TimeoutSec 8 -NoProxy
      if ($CheckPatchedTabs) { $report.patchedTabs.initialTargets = @($initialTargets) }
      $pages = @($initialTargets | Where-Object type -ceq 'page')
      if ($pages.Count -ne 1 -or $pages[0].url -cne 'about:blank') { throw 'Expected a sole fresh isolated Chrome page' }
      $cdp = $pages[0]
      if ($CheckPatchedTabs) { $report.patchedTabs.pageId = $cdp.id }
      if ($UniqueDocumentExport) { $report.documentExport.pageId = $cdp.id }
      if ($CheckDocumentModeNative) { $report.documentMode.pageId = $cdp.id }
      if ($ExactE108DocCandidate) { $report.docsStageReplay.pageId = $cdp.id }
    } else { $cdp = Invoke-RestMethod -Uri "$debugOrigin/json/new?about:blank" -Method Put -TimeoutSec 8 -NoProxy }
    $uri = [uri]$cdp.webSocketDebuggerUrl
    if ($cdp.type -ne 'page' -or $uri.Host -ne '127.0.0.1' -or $uri.Port -ne $DebugPort) { throw 'Bad fixture CDP target' }
    if ($CheckPatchedSurfaces -or $CheckDocumentExport -or $CheckPatchedTabs -or $CheckDocumentModeNative) {
      Invoke-RegistryProbe $uri '' @()
    } else {
      $mathIds = @($before | Where-Object { $_.kind -eq 'm' } | ForEach-Object { $_.id })
      if ($mathIds.Count -ne 2) { throw 'Expected two kernel-verified math block IDs' }
      $report.rendered = Invoke-RegistryProbe $uri $doc $mathIds
    }
    if ($ExactE108DocCandidate) {
      $report.docsStageReplay.finalPages = @(Get-TabsTargets | Where-Object type -ceq 'page')
      if ($report.docsStageReplay.finalPages.Count -ne 1 -or $report.docsStageReplay.finalPages[0].targetId -cne $cdp.id) {
        throw 'Docs candidate replay did not stay in its sole owned browser page'
      }
    }
  } finally {
    if ($cdp.id) { try { Invoke-RestMethod "$debugOrigin/json/close/$($cdp.id)" -TimeoutSec 5 -NoProxy | Out-Null } catch { } }
    if ($CheckDocumentModeNative -and $report.fixture) { $report.fixture.after = Read-DocumentModeStorage; Compare-DocumentModeStorage }
    if ($CheckPatchedTabs -or $CheckPatchedSurfaces) {
      foreach ($fixtureDoc in $report.fixture.docs) {
        $fixtureDoc.afterSha256 = (Get-FileHash -LiteralPath $fixtureDoc.syPath).Hash.ToLowerInvariant()
      }
      $report.fixture.hashesMatch = @($report.fixture.docs | Where-Object { $_.beforeSha256 -cne $_.afterSha256 }).Count -eq 0
      if ($CheckPatchedTabs) {
        $otherFixtureFiles = @($report.fixture.resources) + @($report.fixture.settings)
        foreach ($file in $otherFixtureFiles) { $file.afterSha256 = (Get-FileHash -LiteralPath $file.path).Hash.ToLowerInvariant() }
        $report.fixture.hashesMatch = $report.fixture.hashesMatch -and @($otherFixtureFiles | Where-Object { $_.sha256 -cne $_.afterSha256 }).Count -eq 0
      }
    }
    if ($CheckDocumentExport -and $report.fixture) {
      $f = $report.fixture
      $f.afterSha256 = (Get-FileHash -LiteralPath $f.syPath).Hash.ToLowerInvariant()
      $f.assetAfterSha256 = (Get-FileHash -LiteralPath $f.assetFile).Hash.ToLowerInvariant()
      $f.settingsAfterSha256 = (Get-FileHash -LiteralPath $f.settingsPath).Hash.ToLowerInvariant()
      $f.after = if ($UniqueDocumentExport) { Read-UniqueExportStorage $f } else { @(Snapshot $f.docId) }
      $f.snapshotsMatch = (ConvertTo-Json -InputObject $f.before -Depth 9 -Compress) -ceq (ConvertTo-Json -InputObject $f.after -Depth 9 -Compress)
      $f.hashesMatch = $f.beforeSha256 -ceq $f.afterSha256 -and $f.assetSha256 -ceq $f.assetAfterSha256 -and $f.settingsSha256 -ceq $f.settingsAfterSha256
      $increment = $report.documentExport.increment
      if ($LargeDocumentExport -and $increment.attempted) {
        # The one synthetic API write is bracketed by independent readbacks. Only
        # compare against that separately recorded state after the edit, never against a post-export baseline.
        $f.hashesMatch = $increment.baselineHashesMatch -and $increment.afterEdit.documentSha256 -ceq $f.afterSha256 -and
          $increment.afterEdit.assetSha256 -ceq $f.assetAfterSha256 -and $increment.afterEdit.settingsSha256 -ceq $f.settingsAfterSha256
        $f.snapshotsMatch = $increment.baselineSnapshotsMatch -and
          (ConvertTo-Json -InputObject $increment.afterEdit.snapshot -Depth 9 -Compress) -ceq (ConvertTo-Json -InputObject $f.after -Depth 9 -Compress)
      }
    }
  }
  if ($CheckDocumentModeNative) {
    if (-not $report.documentMode.passed -or -not $report.fixture.storagePreserved) { throw 'E2-01 native checks or storage preservation did not pass; see scoped report' }
  } elseif ($CheckPatchedTabs) {
    if (-not $report.fixture.hashesMatch -or -not $report.patchedTabs.passed) { throw 'E1-08 native tabs gate did not pass or fixture bytes changed' }
  } elseif ($CheckDocumentExport) {
    if (-not $report.fixture.hashesMatch -or -not $report.fixture.snapshotsMatch) { throw 'Export changed native document, asset, settings, or snapshot storage' }
    if (-not $report.documentExport.passed) { throw 'E1-07 native export checks did not pass' }
  } elseif ($CheckPatchedSurfaces) {
    if (-not $report.fixture.hashesMatch) { throw 'Stored synthetic document bytes changed' }
    if (-not ($report.patchedSurfaces.editorAndTabsPassed -and $report.patchedSurfaces.modeRoundtripPassed -and $report.patchedSurfaces.pureKatex.passed -and
        $report.patchedSurfaces.startup.tabLayoutRestored -and $report.patchedSurfaces.popup.passed -and $report.patchedSurfaces.preview.passed -and
        $report.patchedSurfaces.postPreviewEditorPassed -and
        (-not $extendedPatchedSurfaces -or $report.patchedSurfaces.nativeUnload.passed))) {
      throw 'Not all E1-06 patched surface checks passed; see scoped report'
    }
  } else {
  $after = @(Snapshot $doc)
  $report.fixture.after = $after
  $report.fixture.snapshotsMatch = (ConvertTo-Json -InputObject $before -Depth 9 -Compress) -ceq (ConvertTo-Json -InputObject $after -Depth 9 -Compress)
  if ($CheckDiagnosticWorkflow) {
    $report.fixture.bytes.afterSha256 = (Get-FileHash -LiteralPath $storedDoc).Hash.ToLowerInvariant()
    $report.fixture.bytes.hashesMatch = $report.fixture.bytes.beforeSha256 -ceq $report.fixture.bytes.afterSha256
    if (-not $report.fixture.bytes.hashesMatch) { throw 'Stored fixture document bytes changed' }
  }
  if (-not $report.fixture.snapshotsMatch) { throw 'Fixture source, IDs or attributes changed' }
  Assert-RegistryTrace $report.rendered $before
  if ($CheckAssetPrefix) {
    $report.assetPrefix.requests = @(Read-AssetProxyEvidence)
    Assert-AssetPrefixEvidence $report.assetPrefix $wantedPrefixAssets
  }
  if ($CheckPresetRefresh -and -not $report.presetRefresh.passed) { throw "Preset refresh check failed: $($report.presetRefresh.failure)" }
  if ($CheckExportAging -and -not $report.exportAging.passed) { throw "Export aging check failed: $($report.exportAging.failure)" }
  if ($CheckDiagnosticWorkflow -and -not $report.diagnosticWorkflow.passed) { throw "Diagnostic workflow check failed: $($report.diagnosticWorkflow.failure)" }
  }
} catch {
  $report.failure = $_.Exception.Message
  throw
} finally {
  if ($CheckAssetPrefix) {
    try { $report.assetPrefix.requests = @(Read-AssetProxyEvidence) } catch { $report.assetPrefix.readEvidenceError = $_.Exception.Message }
  }
  foreach ($owned in @(@{key='browser'; p=$browser}, @{key='proxy'; p=$fixtureProxy}, @{key='kernel'; p=$kernel})) {
    if ($null -ne $owned.p) {
      $report.cleanup[$owned.key] = $false
      try {
        if (-not $owned.p.HasExited) { $owned.p.Kill($true) }
        $report.cleanup[$owned.key] = $owned.p.WaitForExit(12000)
      } finally { $owned.p.Dispose() }
    }
  }
  if ($kernelOut.IsCompletedSuccessfully) { [IO.File]::WriteAllText((Join-Path $RunRoot 'kernel.stdout.log'), $kernelOut.Result, $utf8) }
  if ($kernelErr.IsCompletedSuccessfully) { [IO.File]::WriteAllText((Join-Path $RunRoot 'kernel.stderr.log'), $kernelErr.Result, $utf8) }
  if ($proxyOut.IsCompletedSuccessfully) { [IO.File]::WriteAllText((Join-Path $RunRoot 'proxy.stdout.log'), $proxyOut.Result, $utf8) }
  if ($proxyErr.IsCompletedSuccessfully) { [IO.File]::WriteAllText((Join-Path $RunRoot 'proxy.stderr.log'), $proxyErr.Result, $utf8) }
  if ($CheckPatchedTabs -or $UniqueDocumentExport -or $ExactE108DocCandidate -or $CheckDocumentModeNative) {
    $report.cleanup.listenersGone = @(Get-NetTCPConnection -LocalPort $ports -State Listen -ErrorAction SilentlyContinue).Count -eq 0
  }
  if ($CheckDocumentExport) { $report.documentExport.Remove('requestById') }
  if ($CheckDocumentModeNative) { $report.documentMode.Remove('requestById') }
  $reportDepth = if ($CheckExportAging -or $CheckAssetPrefix -or $CheckDiagnosticWorkflow -or $CheckPatchedSurfaces -or $CheckDocumentExport -or $CheckPatchedTabs -or $CheckDocumentModeNative) { 32 } else { 16 }
  [IO.File]::WriteAllText($OutFile, ($report | ConvertTo-Json -Depth $reportDepth), $utf8)
}
if ($report.cleanup.browser -ne $true -or $report.cleanup.kernel -ne $true -or ($CheckAssetPrefix -and $report.cleanup.proxy -ne $true)) { throw 'Fixture process cleanup incomplete' }
if (($CheckPatchedTabs -or $UniqueDocumentExport -or $ExactE108DocCandidate -or $CheckDocumentModeNative) -and -not $report.cleanup.listenersGone) { throw 'E1-08 loopback listener cleanup incomplete' }
if ($CheckDocumentModeNative) { Write-Output 'E2-01 patched native document and block mode gate PASS' }
elseif ($CheckPatchedTabs) { Write-Output 'E1-08 patched Web native tabs gate PASS' }
elseif ($CheckAssetPrefix) { Write-Output "E1-04 patched registry asset prefix PASS: $doc" }
elseif ($CheckPresetRefresh) { Write-Output "E1-02 patched registry preset refresh PASS: $doc" }
elseif ($CheckExportAging) { Write-Output "E1-03 patched registry export aging PASS: $doc" }
elseif ($CheckDiagnosticWorkflow) { Write-Output "E1-05 patched registry diagnostic workflow PASS: $doc" }
elseif ($CheckPatchedSurfaces) { Write-Output "E1-06 scoped patched registry surface gate PASS: $($a.id), $($b.id)" }
elseif ($UniqueDocumentExport) { Write-Output "E1-08 native compact whole-document unique gate PASS: $($report.fixture.docId)" }
elseif ($CheckDocumentExport) { Write-Output "E1-07 scoped native document export gate PASS: $($report.fixture.docId)" }
else { Write-Output "E1-01 patched registry PASS: $doc" }
