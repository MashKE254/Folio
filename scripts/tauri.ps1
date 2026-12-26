param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('dev', 'build')]
  [string]$Mode
)

# Auto-locate a complete MSVC BuildTools/Community toolchain with both headers & x64 libs
$roots = @(
  'C:\Program Files (x86)\Microsoft Visual Studio',
  'C:\Program Files\Microsoft Visual Studio'
)
$vc = $null
foreach ($r in $roots) {
  if (!(Test-Path $r)) { continue }
  $found = Get-ChildItem $r -Recurse -Filter 'excpt.h' -ErrorAction SilentlyContinue |
    Select-Object -First 1
  if ($found) {
    $vc = Split-Path (Split-Path $found.FullName -Parent) -Parent
    break
  }
}

$sdkRoot = 'C:\Program Files (x86)\Windows Kits\10'
if ($vc -and (Test-Path "$sdkRoot\Lib")) {
  $ver = (Get-ChildItem "$sdkRoot\Lib" -Directory | Sort-Object Name -Descending | Select-Object -First 1).Name
  $env:PATH = "$vc\bin\HostX64\x64;$sdkRoot\bin\$ver\x64;$env:PATH"
  $env:INCLUDE = "$vc\include;$sdkRoot\Include\$ver\ucrt;$sdkRoot\Include\$ver\um;$sdkRoot\Include\$ver\shared;$sdkRoot\Include\$ver\winrt;$sdkRoot\Include\$ver\cppwinrt"
  $env:LIB = "$vc\lib\x64;$sdkRoot\Lib\$ver\ucrt\x64;$sdkRoot\Lib\$ver\um\x64"
}

npx tauri $Mode
exit $LASTEXITCODE
