# Windows PowerShell 7. Fresh owned frozen Web kernel and Chrome only; never imports another gate.
param([Parameter(Mandatory)][ValidatePattern('^(?:e20[345]-native-web-r18[012]|e205-native-preferences-r183)-[a-zA-Z0-9_-]+$')][string]$RunName,
  [ValidateRange(1024,65535)][int]$Port=38665,[ValidateRange(1024,65535)][int]$DebugPort=39665,
  [string]$ChromeExe='C:\Program Files\Google\Chrome\Application\chrome.exe',[switch]$Completion,[switch]$Snippets,[switch]$Preferences)
$ErrorActionPreference='Stop'
if (-not $IsWindows -or $PSVersionTable.PSVersion.Major -lt 7) { throw 'Use Windows pwsh 7' }
$repo=(Resolve-Path "$PSScriptRoot\..\..\..").Path
$tmp=(Get-Item -LiteralPath "$repo\tmp" -Force).FullName
if ((Get-Item -LiteralPath $tmp -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Reparse-point tmp forbidden' }
$run=Join-Path $tmp $RunName
if ((Split-Path $run -Parent) -ne $tmp -or (Test-Path -LiteralPath $run)) { throw 'Expected a fresh direct tmp/e203-native-web-r180-* run path' }
if ($Port -eq $DebugPort -or @(Get-NetTCPConnection -LocalPort @($Port,$DebugPort) -State Listen -ErrorAction SilentlyContinue).Count) { throw 'Fixture loopback ports in use' }
$origin="http://127.0.0.1:$Port"; $debug="http://127.0.0.1:$DebugPort"
$hostRoot=Join-Path $tmp 'patched-host-20261118'
$app=Join-Path $hostRoot 'src\app'; $exe=Join-Path $hostRoot 'app\kernel\SiYuan-Kernel.exe'
$bundle='main.4a708a5ce67bd987b8e1.js'; $bundlePath="/stage/build/desktop/$bundle"
$plugin='siyuan-typst-plugin-next'; $rootZip=Join-Path $repo 'package.zip'; $zip=$rootZip
$rootBaseline='930a54f0bd07e80bdab1fe076fee3a831762c07d2d966538fac5ae66fae1729c'
$mode='e203-native-web-r180'
$expected=[ordered]@{archive='930a54f0bd07e80bdab1fe076fee3a831762c07d2d966538fac5ae66fae1729c';kernel='879ca314ac2e3c7133c38d86e646664eeda8ff330be91cdb1b9bc9f0f0d0f1f1';bundle='0b4762cf3f54d1f298a497bdb9f659552efa968308094b9835efdd2adaf4c69f';'index.js'='85f01c5b3e7b3e2258c099cf30a96bfce6485e4f217def2e7fcf4c3f6267c8ea';'typst-worker.mjs'='39a424cff4ab83e2142c87f4033c773fee92c9009ab41edaf91e986bbe047e9f';'wasm/typst_ts_web_compiler_bg.wasm'='4c99d98b4dbee8b924811c0ee6acc8dc9e1199881d412c2890eb7fa2ab8b2295'}
function FileHash($path) { (Get-FileHash -LiteralPath $path).Hash.ToLowerInvariant() }
function HttpHash($path) { [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData((Invoke-WebRequest ($origin+$path) -NoProxy -TimeoutSec 8 -MaximumRedirection 0).RawContentStream.ToArray())).ToLowerInvariant() }
if ((FileHash $rootZip) -cne $rootBaseline -or (FileHash $exe) -cne $expected.kernel -or (FileHash (Join-Path $app $bundlePath)) -cne $expected.bundle) { throw 'Pinned root or frozen host identity mismatch' }
if (@($Completion,$Snippets,$Preferences | Where-Object {$_}).Count -gt 1) { throw 'Select a single gate mode' }
$mode=if ($Preferences) {'e205-native-preferences-r183'} elseif ($Snippets) {'e205-native-web-r182'} elseif ($Completion) {'e204-native-web-r181'} else {'e203-native-web-r180'}
if ($RunName -cnotlike "$mode-*") { throw 'Fixture name must match the selected gate' }
$variant=if ($Preferences) {'web-snippet-preferences'} elseif ($Snippets) {'web-snippets'} elseif ($Completion) {'web-completion'} else {'web-highlight-c'}
$stage=Join-Path $tmp $(if ($Preferences) {'e108-ci-r182-snippet-preferences-b'} elseif ($Snippets) {'e108-ci-r181-snippets'} elseif ($Completion) {'e108-ci-r180-completion'} else {'e108-ci-r179-highlight-c'})
$zip=Join-Path $stage 'package.zip'
foreach ($p in @($stage,$zip)) {
  if ((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Unexpected reparse input: $p" }
}
$expected.archive=if ($Preferences) {'276c3350a26088a3cfd420e4c29746048b70e13ace151417e300cd7b82a61a73'} elseif ($Snippets) {'5e7d54092b986ee66c8f47b24f5db0bb3f240ef588ee642eb5913b1a39912590'} elseif ($Completion) {'3aa738273316946d3ff411c5bde29be51fa35dc28ace0d3c591e114ec7f77903'} else {'8b75d895e1490bdf13c327fed4427bbc8f4a0ec9f2fe5d9791f2892f2808a986'}
$expected['index.js']=if ($Preferences) {'a22fd20576a5b2a763c12918ccedf46b4141714ee119ecfd8cb99a78e8fd0a95'} elseif ($Snippets) {'6d27d78647f552bdcfbbdb61a3a44f512340d62b744189a5232d538470262dba'} elseif ($Completion) {'d34a91c2bd142225be5f02d4e66150c2b1796cd77895ae66590f88b24dad83af'} else {'99e0b183b2c33115e30373fddc13e76cb0b4b8fa559898d4e8db08e0bbd43445'}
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
$kernel=$browser=$runner=$kernelStdout=$kernelStderr=$null
New-Item -ItemType Directory -Path $run | Out-Null
$ws=(New-Item -ItemType Directory -Path "$run\ws").FullName
$homeDir=(New-Item -ItemType Directory -Path "$run\home").FullName
$tempDir=(New-Item -ItemType Directory -Path "$run\temp").FullName
$profile=(New-Item -ItemType Directory -Path "$run\browser").FullName
try {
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
  $install=Join-Path $ws "data\plugins\$plugin"; Expand-Archive -LiteralPath $zip -DestinationPath $install
  if ((FileHash $zip) -cne $expected.archive) { throw 'Selected archive changed during install' }
  foreach ($file in @('index.js','typst-worker.mjs','wasm/typst_ts_web_compiler_bg.wasm')) {
    $a=FileHash (Join-Path $install $file); $b=HttpHash "/plugins/$plugin/$file"
    if ($a -cne $expected[$file] -or $b -cne $expected[$file]) { throw "Installed/served plugin hash mismatch: $file" }
    $report.installedAndServed[$file]=@{installed=$a;served=$b}
  }
  $store=(New-Item -ItemType Directory -Force -Path (Join-Path $ws "data\storage\petal\$plugin")).FullName
  $settingsSeed='{"mode":"katex-first","fixtureSentinel":"e203-native-web-r180"}'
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
  $probe=Join-Path $tmp "$mode-probe.js"
  $item=Get-Item -LiteralPath $probe -Force
  if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Probe must be a regular owned file' }
  $report.gateSha256=FileHash $PSCommandPath; $report.probeSha256=FileHash $probe
  $runner=StartOwned $node @($probe,$origin,$debug,$ws) $true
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
  foreach ($log in @(@{name='kernel.stdout';t=$kernelStdout},@{name='kernel.stderr';t=$kernelStderr},@{name='probe.stdout';t=$runnerOut},@{name='probe.stderr';t=$runnerErr})) {
    if ($log.t.IsCompletedSuccessfully) { [IO.File]::WriteAllText((Join-Path $run ($log.name+'.log')),$log.t.Result) }
  }
  [IO.File]::WriteAllText((Join-Path $run 'host.json'),($report | ConvertTo-Json -Depth 10))
}
if ($report.failure -or $report.probeExit -ne 0 -or -not $report.rootArchiveUnchanged -or -not $report.selectedArchiveUnchanged -or @($report.cleanup.Values | Where-Object { $_ -ne $true }).Count) { throw "Native $mode gate did not pass: $run; $($report.failure)" }
"Native $mode gate passed: $run"
