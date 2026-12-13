param([string]$Destination = "dist")
$ErrorActionPreference = 'Stop'
$dir = (New-Item -Force -ItemType Directory -Path $Destination).FullName
$version = (Get-Content -Raw -LiteralPath package.json | ConvertFrom-Json).version
$pkg = Join-Path $dir "dsh-api-hub-$version.tgz"
$exe = Join-Path $dir "API-Hub-$version-Setup.exe"
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$meta = Join-Path $dir "Version.cs"
$probe = Join-Path $dir 'extracted.bin'
foreach ($path in $probe,$meta,$exe,$pkg) { if (Test-Path $path) { throw "Use an empty build directory" } }
npm.cmd pack --ignore-scripts --pack-destination $dir
if ($LASTEXITCODE -ne 0) { throw "npm pack failed" }
$entries = tar -tf $pkg
if ($LASTEXITCODE -ne 0 -or $entries -notcontains "package/lib/client.js" -or $entries -notcontains "package/lib/server.mjs") { throw "Incomplete archive" }
if ($entries -notmatch '^package/(lib/(client\.js|index\.js|server\.mjs|proxy-fetch\.mjs|yaml-lite\.mjs)|assets/icon(-180\.png|\.svg)|docs/screenshot\.png|LICENSE|README\.md|providers\.example\.json|package\.json|cordis\.patch\.yml)$') { throw 'Unexpected package files' }
Set-Content -Encoding ascii -LiteralPath $meta -Value ('[assembly:System.Reflection.AssemblyVersion("' + $version + '.0")]')
& $compiler /nologo /codepage:65001 /target:winexe /optimize+ /reference:System.Windows.Forms.dll "/out:$exe" "/resource:$pkg,plugin.tgz" $meta (Join-Path $PSScriptRoot "Setup.cs")
if ($LASTEXITCODE -ne 0) { throw "Compilation failed" }
$info = New-Object System.Diagnostics.ProcessStartInfo
$info.FileName = $exe
$info.Arguments = '--extract "' + $probe + '"'
$info.UseShellExecute = $false
$test = [Diagnostics.Process]::Start($info)
if (!$test.WaitForExit(15000)) { throw "Self-test timed out" }
if ($test.ExitCode -ne 0 -or (Get-FileHash $probe).Hash -ne (Get-FileHash $pkg).Hash) { throw "Embedded archive mismatch" }
Get-FileHash $exe,$pkg | Format-List
