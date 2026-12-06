# Windows PowerShell 7. Fresh owned frozen Web kernel and Chrome only; never imports another gate.
param([Parameter(Mandatory)][ValidatePattern('^r4-native-(?:embed|readonly)-[a-zA-Z0-9_-]+$')][string]$RunName,
  [ValidateRange(1024,65535)][int]$Port=38664,[ValidateRange(1024,65535)][int]$DebugPort=39664,
  [string]$ChromeExe='C:\Program Files\Google\Chrome\Application\chrome.exe',
  [switch]$Combined,[switch]$Reverse,
  [ValidateSet('embed-b','embed-c','r174')][string]$Candidate='embed-b',
  [ValidatePattern('^(?:|[0-9a-f]{64})$')][string]$CandidateZipSha256='',
  [ValidatePattern('^(?:|[0-9a-f]{64})$')][string]$CandidateEntrySha256='',
  [ValidatePattern('^(?:|[0-9a-f]{64})$')][string]$R174ManifestSha256='', [switch]$R174Readonly)
$ErrorActionPreference='Stop'
if (-not $IsWindows -or $PSVersionTable.PSVersion.Major -lt 7) { throw 'Use Windows pwsh 7' }
$repo=(Resolve-Path "$PSScriptRoot\..\..\..").Path
$tmp=(Get-Item -LiteralPath "$repo\tmp" -Force).FullName
if ((Get-Item -LiteralPath $tmp -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Reparse-point tmp forbidden' }
$run=Join-Path $tmp $RunName
if ((Split-Path $run -Parent) -ne $tmp -or (Test-Path -LiteralPath $run)) { throw 'Expected a fresh direct tmp/r4-native-embed-* run path' }
if ($Port -eq $DebugPort -or @(Get-NetTCPConnection -LocalPort @($Port,$DebugPort) -State Listen -ErrorAction SilentlyContinue).Count) { throw 'Fixture loopback ports in use' }
$origin="http://127.0.0.1:$Port"; $debug="http://127.0.0.1:$DebugPort"
$hostRoot=Join-Path $tmp 'patched-host-20261118'
$app=Join-Path $hostRoot 'src\app'; $exe=Join-Path $hostRoot 'app\kernel\SiYuan-Kernel.exe'
$bundle='main.4a708a5ce67bd987b8e1.js'; $bundlePath="/stage/build/desktop/$bundle"
$plugin='siyuan-typst-plugin-next'; $rootZip=Join-Path $repo 'package.zip'; $zip=$rootZip
$rootBaseline='930a54f0bd07e80bdab1fe076fee3a831762c07d2d966538fac5ae66fae1729c'
$mode='r4-native-embed'
$expected=[ordered]@{archive='930a54f0bd07e80bdab1fe076fee3a831762c07d2d966538fac5ae66fae1729c';kernel='879ca314ac2e3c7133c38d86e646664eeda8ff330be91cdb1b9bc9f0f0d0f1f1';bundle='0b4762cf3f54d1f298a497bdb9f659552efa968308094b9835efdd2adaf4c69f';'index.js'='85f01c5b3e7b3e2258c099cf30a96bfce6485e4f217def2e7fcf4c3f6267c8ea';'typst-worker.mjs'='39a424cff4ab83e2142c87f4033c773fee92c9009ab41edaf91e986bbe047e9f';'wasm/typst_ts_web_compiler_bg.wasm'='4c99d98b4dbee8b924811c0ee6acc8dc9e1199881d412c2890eb7fa2ab8b2295'}
function FileHash($path) { (Get-FileHash -LiteralPath $path).Hash.ToLowerInvariant() }
function HttpHash($path) { [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData((Invoke-WebRequest ($origin+$path) -NoProxy -TimeoutSec 8 -MaximumRedirection 0).RawContentStream.ToArray())).ToLowerInvariant() }
if ((FileHash $rootZip) -cne $rootBaseline -or (FileHash $exe) -cne $expected.kernel -or (FileHash (Join-Path $app $bundlePath)) -cne $expected.bundle) { throw 'Pinned root or frozen host identity mismatch' }
if (($Reverse -or $Candidate -ne 'embed-b') -and -not $Combined) { throw 'Reverse evidence and candidate selection require -Combined' }
$r174=$Combined -and $Candidate -ceq 'r174'
if ($r174) {
  $runPattern=if ($R174Readonly) {'^r4-native-readonly-r174-'} else {'^r4-native-embed-r174-'}
  if (-not $R174ManifestSha256 -or $RunName -cnotmatch $runPattern -or $R174Readonly.IsPresent -eq $Reverse.IsPresent) { throw 'R174 needs a manifest pin and exactly one of reverse embed or readonly mode' }
} elseif ($R174ManifestSha256 -or $R174Readonly -or $RunName -cnotmatch '^r4-native-embed-') { throw 'Unexpected R174 arguments' }
if ($R174Readonly) { $mode='r4-native-readonly' }
$variant=if ($R174Readonly) {'r174-readonly'} elseif ($r174) {'r174-reverse'} elseif ($Reverse) {'combined-reverse'} elseif ($Combined) {'combined'} else {'baseline'}
$frozenApp=$app
if ($Combined) {
  if ($r174) {
    if ($CandidateZipSha256 -cne '747bc0469e8c3c2b50bb4ddc66ce86d9b209b876f0f034c2173759afae4f41de' -or
        $CandidateEntrySha256 -cne 'ae546f5af2dd412c25e21c5b10fc43cc13516c910e5b0922add6649f4faa9a46') { throw 'R174 host validation requires the exact approved r173 plugin' }
    $stage=Join-Path $tmp 'r4-host-combined-r174'
    $manifestPath=Join-Path $stage 'desktop-manifest.json'
    $fixedDesktop=Join-Path $stage 'app/stage/build/desktop'
    $zip=Join-Path $tmp 'e108-ci-r173-readonly/package.zip'
    foreach ($dir in @($stage,(Join-Path $stage 'app'),(Join-Path $stage 'app/stage'),(Join-Path $stage 'app/stage/build'),$fixedDesktop,(Split-Path -Parent $zip))) {
      $item=Get-Item -LiteralPath $dir -Force
      if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "Invalid R174 artifact input directory: $dir" }
    }
    $item=Get-Item -LiteralPath $manifestPath -Force
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or (FileHash $manifestPath) -cne $R174ManifestSha256) { throw 'R174 manifest identity mismatch' }
    $manifest=[IO.File]::ReadAllText($manifestPath) | ConvertFrom-Json -AsHashtable
    if ((FileHash $manifestPath) -cne $R174ManifestSha256) { throw 'R174 manifest changed during read' }
    $bundle=$manifest.bundleFilename
    if ($bundle -cnotmatch '^main\.[0-9a-f]+\.js$' -or $manifest.bundleSha256 -cnotmatch '^[0-9a-f]{64}$' -or $manifest.files -isnot [Collections.IDictionary]) { throw 'Unexpected R174 manifest schema' }
    $overlayHashes=[ordered]@{}
    foreach ($key in $manifest.files.Keys) {
      $name=$key -creplace '^app/stage/build/desktop/', ''
      $sha=$manifest.files[$key]
      if ($name -cnotmatch '^(?:index\.html|[a-z0-9]+\.[0-9a-f]+\.(?:js|css))$' -or $sha -cnotmatch '^[0-9a-f]{64}$' -or $overlayHashes.Contains($name)) { throw "Unexpected or duplicate R174 desktop manifest member: $key" }
      $overlayHashes[$name]=$sha
    }
    if (-not $overlayHashes.Contains('index.html') -or $overlayHashes[$bundle] -cne $manifest.bundleSha256) { throw 'R174 entry/main manifest mismatch' }
    $actualNames=@(Get-ChildItem -LiteralPath $fixedDesktop -Force | ForEach-Object Name)
    if (@(Compare-Object -ReferenceObject @($overlayHashes.Keys) -DifferenceObject $actualNames -CaseSensitive).Count) { throw 'R174 manifest does not match exact desktop directory contents' }
    $bundlePath="/stage/build/desktop/$bundle"
    $expected.archive=$CandidateZipSha256; $expected['index.js']=$CandidateEntrySha256; $expected.bundle=$manifest.bundleSha256
  } else {
  if ($Candidate -ceq 'embed-b') {
    if ($CandidateZipSha256 -cne '754adf3b5c26d66ef0195d8f13db50255628510088fe4f0a29f5079c979a6caf' -or
        $CandidateEntrySha256 -cne 'f4f23d011461dedd1874686ed6372976c9d2d46c37b5a73899814e98fe9ff8a6') { throw 'Combined mode requires exact approved B ZIP and entry digests' }
  } elseif ($CandidateZipSha256 -cne 'a28fc824912dfa2d3883a917a222761d9ffa3175a3aa055c37cafda6e471cd2c' -or
      $CandidateEntrySha256 -cne '914e4660bc2900fb0f6fa97e7ad50b8ecb6c513410996a2184a2776f8cc8dfa6') { throw 'Combined mode requires exact approved C ZIP and entry digests' }
  $zip=Join-Path $tmp "e108-ci-r172-$Candidate/package.zip"
  $fixedDesktop=Join-Path $tmp 'r4-embed-host-isolated-task54/app/stage/build/desktop'
  $bundle='main.a9552a3d99480e2801a6.js'; $bundlePath="/stage/build/desktop/$bundle"
  $expected.archive=$CandidateZipSha256; $expected['index.js']=$CandidateEntrySha256
  $expected.bundle='2b8f89a694937d614a49d195cc29c6e6f8644344c158e284db04e5f3300ea445'
  $overlayHashes=[ordered]@{
    'index.html'='aa9cc4aa5dd357573f7ccddcdef46ab3bf5f7d4a9c91bc66fb37cb904499a83a';
    'main.a9552a3d99480e2801a6.js'=$expected.bundle;
    'startup.74df55a23dbae243b65e.js'='08083cb45aa7fba7f57382dab7f57011143c057d4789a57ef483a5c2e2bafb19';
    '36.f46702aed053742ba5c2.js'='e5aaba3c2ab9679290a8af85585c3b5043e386f97e1eab0807958bd8aac05bc0';
    '432.cb8cd95eca6cc225be1f.js'='7279eaac793da094b5943479265ac6e876fb7d8c8fab071d637ab41f28191e1f';
    '491.a478defdae4743e0c6c5.js'='67214a505522d10c420305bc4acb58c468b93851fa99c4f459c66fee8f274f3b';
    '500.2151f014631b9e36b4ed.js'='ecf6cfd9f7034f4be71ee4b9536f670f1fed48160b684cf0a7eb1c19d889dbd0';
    '615.80597389f12bc5a8d9da.js'='d852642b469aa423b8d06d2a469ed34a82e40964838ff0c939c8bd22bec3b73a';
    '918.86cdbf60a74cd3fc4d6e.js'='debb525a81d7a7c46654a16b28d44a3b1c0404cb34d22f1fb32461cfd59a05ec';
    '995.3b1b2ecd50206fc611db.js'='26f6a8fe8addc122cb5fcbbb10c1a93cb167306449832c9a849be40187528f82';
    'base.bf71273716b2f1842a6a.css'='e1b4bc09845056bd87aafc367f85cf28fd6c748cf52ebedb594ca21e3be27ddc';
    'base.d76a96ec6dd709a5db92.css'='0f5ba3c699b809fee4c6bec7fc65ed1c6f16d9000b7ebeb49acd68047092713e'
  }
  }
  foreach ($p in @($zip,$fixedDesktop)+@($overlayHashes.Keys | ForEach-Object {Join-Path $fixedDesktop $_})) {
    if ((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Unexpected reparse input: $p" }
  }
  foreach ($name in $overlayHashes.Keys) { if ((FileHash (Join-Path $fixedDesktop $name)) -cne $overlayHashes[$name]) { throw "Fixed desktop artifact mismatch: $name" } }
} elseif ($CandidateZipSha256 -or $CandidateEntrySha256) { throw 'Plugin pins require -Combined' }
if ((FileHash $zip) -cne $expected.archive) { throw 'Selected archive identity mismatch' }
function StartOwned($file,[string[]]$argsList,[bool]$redirect) {
  $p=[Diagnostics.ProcessStartInfo]::new($file); $p.WorkingDirectory=$run; $p.UseShellExecute=$false; $p.CreateNoWindow=$true
  $p.RedirectStandardOutput=$redirect; $p.RedirectStandardError=$redirect
  foreach ($a in $argsList) { $p.ArgumentList.Add($a) }
  foreach ($k in @($p.Environment.Keys)) { if ($k -like 'SIYUAN_*' -or $k -in @('NODE_OPTIONS','NODE_PATH','NODE_V8_COVERAGE','NODE_EXTRA_CA_CERTS')) { [void]$p.Environment.Remove($k) } }
  $p.Environment['TMP']=$tempDir; $p.Environment['TEMP']=$tempDir
  [Diagnostics.Process]::Start($p)
}
function OwnedListener($process,$portNumber) {
  if ($process.HasExited) { throw 'Owned fixture process exited' }
  $ls=@(Get-NetTCPConnection -OwningProcess $process.Id -State Listen -ErrorAction SilentlyContinue)
  if (@($ls | Where-Object LocalAddress -notin @('127.0.0.1','::1')).Count) { throw 'Owned fixture starts a non-loopback listener' }
  return @($ls | Where-Object { $_.LocalAddress -eq '127.0.0.1' -and $_.LocalPort -eq $portNumber }).Count -eq 1
}
function Api($route,$payload) {
  $r=Invoke-RestMethod ($origin+$route) -Method Post -ContentType 'application/json; charset=utf-8' -Body (ConvertTo-Json -InputObject $payload -Compress -Depth 8) -NoProxy -TimeoutSec 8 -MaximumRedirection 0
  if ($r.code -ne 0) { throw "Fixture API $route failed ($($r.code))" }; $r.data
}
$report=[ordered]@{mode=$mode;variant=$variant;archive=$zip;expected=$expected;origin=$origin;debugOrigin=$debug;cleanup=[ordered]@{};installedAndServed=[ordered]@{}}
if ($Combined) { $report.candidate=$Candidate }
if ($r174) { $report.manifest=[ordered]@{path=$manifestPath;sha256=$R174ManifestSha256;bundleFilename=$bundle;bundleSha256=$expected.bundle} }
$kernel=$browser=$runner=$kernelStdout=$kernelStderr=$null
New-Item -ItemType Directory -Path $run | Out-Null
$ws=(New-Item -ItemType Directory -Path "$run\ws").FullName
$homeDir=(New-Item -ItemType Directory -Path "$run\home").FullName
$tempDir=(New-Item -ItemType Directory -Path "$run\temp").FullName
$profile=(New-Item -ItemType Directory -Path "$run\browser").FullName
try {
  if ($Combined) {
    $app=(New-Item -ItemType Directory -Path "$run\app").FullName
    # Copy static support from the frozen app, skipping desktop so no old entry/chunks coexist.
    $skipDesktop=Join-Path $frozenApp 'stage/build/desktop'
    foreach ($name in @('stage','appearance','guide')) {
      & robocopy.exe (Join-Path $frozenApp $name) (Join-Path $app $name) /E /XJ /SL /XD $skipDesktop /R:0 /W:0 /NFL /NDL /NJH /NJS /NP | Out-Null
      if ($LASTEXITCODE -ge 8) { throw "Unable to copy frozen app subtree: $name" }
    }
    $overlay=(New-Item -ItemType Directory -Path (Join-Path $app 'stage/build/desktop')).FullName
    foreach ($name in $overlayHashes.Keys) {
      $target=Join-Path $overlay $name
      Copy-Item -LiteralPath (Join-Path $fixedDesktop $name) -Destination $target
      if ((FileHash $target) -cne $overlayHashes[$name]) { throw "Owned overlay copy mismatch: $name" }
    }
    $report.overlay=[ordered]@{artifactPath=$fixedDesktop;app=$app;files=$overlayHashes;served=[ordered]@{};scope=$(if ($r174) {'manifest-verified r174 desktop build artifact'} else {'exact desktop build artifact; later source-only error catch not included'})}
  }
  $kernel=StartOwned $exe @('serve','--wd',$app,'--workspace',$ws,'--home-dir',$homeDir,'--port',"$Port",'--fixed-port=false','--mode','prod','--lang','en') $true
  $kernelStdout=$kernel.StandardOutput.ReadToEndAsync(); $kernelStderr=$kernel.StandardError.ReadToEndAsync()
  $clock=[Diagnostics.Stopwatch]::StartNew(); $boot=$null
  do {
    if (OwnedListener $kernel $Port) { try { $boot=Api '/api/system/bootProgress' @{} } catch { $boot=$null }; if ($boot.progress -eq 100) { break } }
    Start-Sleep -Milliseconds 300
  } while ($clock.ElapsedMilliseconds -lt 90000)
  if ($boot.progress -ne 100) { throw 'Frozen kernel not ready' }
  $report.version=Api '/api/system/version' @{}
  $info=Api '/api/system/getWorkspaceInfo' @{}
  if ($report.version -cne '3.8.10' -or [IO.Path]::GetFullPath($info.workspaceDir) -ine $ws -or (HttpHash $bundlePath) -cne $expected.bundle) { throw 'Unexpected served host version, workspace or JS' }
  $report.workspaceVerified=$true
  if ($Combined) {
    foreach ($name in $overlayHashes.Keys) {
      # Go's static handler redirects index.html to the directory URL, which Chrome opens natively.
      $route=if ($name -ceq 'index.html') {'/stage/build/desktop/'} else {"/stage/build/desktop/$name"}
      $hash=HttpHash $route
      if ($hash -cne $overlayHashes[$name]) { throw "Served desktop overlay mismatch: $name" }
      $report.overlay.served[$name]=$hash
    }
  }
  $install=Join-Path $ws "data\plugins\$plugin"; Expand-Archive -LiteralPath $zip -DestinationPath $install
  if ((FileHash $zip) -cne $expected.archive) { throw 'Selected archive changed during install' }
  foreach ($file in @('index.js','typst-worker.mjs','wasm/typst_ts_web_compiler_bg.wasm')) {
    $a=FileHash (Join-Path $install $file); $b=HttpHash "/plugins/$plugin/$file"
    if ($a -cne $expected[$file] -or $b -cne $expected[$file]) { throw "Installed/served plugin hash mismatch: $file" }
    $report.installedAndServed[$file]=@{installed=$a;served=$b}
  }
  $store=(New-Item -ItemType Directory -Force -Path (Join-Path $ws "data\storage\petal\$plugin")).FullName
  $settingsSeed=ConvertTo-Json -Compress -InputObject @{mode='katex-first';fixtureSentinel=$mode}
  [IO.File]::WriteAllText((Join-Path $store 'settings.json'),$settingsSeed)
  if ((Api '/api/setting/setBazaar' @{trust=$true}).trust -ne $true) { throw 'Fixture marketplace opt-in failed' }
  $enabled=Api '/api/petal/setPetalEnabled' @{packageName=$plugin;enabled=$true}
  if ($enabled.name -cne $plugin -or $enabled.enabled -ne $true) { throw 'Fixture plugin enable failed' }
  $listed=@(Api '/api/petal/loadPetals' @{frontend='browser-desktop';names=@($plugin)} | Where-Object {$_.name -ceq $plugin -and $_.enabled -and $_.js})
  if ($listed.Count -ne 1) { throw 'Fixture plugin not served to browser desktop' }
  $browser=StartOwned $ChromeExe @('--headless=new','--window-size=1440,1000',"--remote-debugging-port=$DebugPort",'--remote-debugging-address=127.0.0.1',"--user-data-dir=$profile",'--disable-background-networking','--disable-extensions','--disable-gpu','--no-first-run','--no-default-browser-check','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost','about:blank') $false
  $clock.Restart(); do { if (OwnedListener $browser $DebugPort) { break }; Start-Sleep -Milliseconds 250 } while ($clock.ElapsedMilliseconds -lt 15000)
  if (-not (OwnedListener $browser $DebugPort)) { throw 'Owned Chrome CDP not ready' }
  $nodeLauncher=(Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
  $node=[string](& $nodeLauncher -p 'process.execPath')
  if ($LASTEXITCODE -ne 0 -or $node -notmatch '^[A-Za-z]:\\.+\\node\.exe$' -or -not (Test-Path -LiteralPath $node -PathType Leaf)) { throw 'Windows Node runtime not found' }
  $probe=Join-Path $PSScriptRoot $(if ($R174Readonly) {'probe-r4-native-readonly.js'} else {'probe-r4-native-embed.js'})
  $report.gateSha256=FileHash $PSCommandPath; $report.probeSha256=FileHash $probe
  $runner=StartOwned $node @($probe,$origin,$debug,$ws,(Join-Path $app $bundlePath),$variant,$expected.bundle) $true
  $runnerOut=$runner.StandardOutput.ReadToEndAsync(); $runnerErr=$runner.StandardError.ReadToEndAsync()
  if (-not $runner.WaitForExit(420000)) { throw 'Native UI gate timed out' }
  $report.probeExit=$runner.ExitCode
} catch { $report.failure=$_.Exception.Message; $report.stack=$_.ScriptStackTrace }
finally {
  foreach ($owned in @(@{key='probe';p=$runner},@{key='browser';p=$browser},@{key='kernel';p=$kernel})) {
    if ($null -ne $owned.p) { try { if (-not $owned.p.HasExited) { $owned.p.Kill($true) }; $report.cleanup[$owned.key]=$owned.p.WaitForExit(12000) } catch { $report.cleanup[$owned.key]=$false } finally { $owned.p.Dispose() } }
  }
  $report.cleanup.listenersGone=@(Get-NetTCPConnection -LocalPort @($Port,$DebugPort) -State Listen -ErrorAction SilentlyContinue).Count -eq 0
  $report.rootArchiveUnchanged=(FileHash $rootZip) -ceq $rootBaseline
  $report.selectedArchiveUnchanged=(FileHash $zip) -ceq $expected.archive
  if ($r174) { $report.manifestUnchanged=(FileHash $manifestPath) -ceq $R174ManifestSha256 }
  foreach ($log in @(@{name='kernel.stdout';t=$kernelStdout},@{name='kernel.stderr';t=$kernelStderr},@{name='probe.stdout';t=$runnerOut},@{name='probe.stderr';t=$runnerErr})) {
    if ($log.t.IsCompletedSuccessfully) { [IO.File]::WriteAllText((Join-Path $run ($log.name+'.log')),$log.t.Result) }
  }
  [IO.File]::WriteAllText((Join-Path $run 'host.json'),($report | ConvertTo-Json -Depth 10))
}
if ($report.failure -or $report.probeExit -ne 0 -or -not $report.rootArchiveUnchanged -or -not $report.selectedArchiveUnchanged -or ($r174 -and -not $report.manifestUnchanged) -or @($report.cleanup.Values | Where-Object { $_ -ne $true }).Count) { throw "Native $mode gate did not pass: $run; $($report.failure)" }
"Native $mode gate passed: $run"
