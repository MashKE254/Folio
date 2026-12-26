param(
  [ValidateSet('debug', 'release')]
  [string]$Variant = 'debug'
)

$ErrorActionPreference = 'Stop'

# Auto-detect JDK 21 / Android Studio JBR
if (!$env:JAVA_HOME -or !(Test-Path "$env:JAVA_HOME\bin\java.exe")) {
  $candidates = @(
    'C:\Program Files\Java\jdk-21',
    'C:\Program Files\Android\Android Studio\jbr'
  )
  foreach ($c in $candidates) {
    if (Test-Path "$c\bin\java.exe") { $env:JAVA_HOME = $c; break }
  }
}

# Auto-detect Android SDK
if (!$env:ANDROID_HOME -or !(Test-Path $env:ANDROID_HOME)) {
  $sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
  if (Test-Path $sdk) { $env:ANDROID_HOME = $sdk }
}
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:PATH = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:PATH"

Write-Host "JAVA_HOME=$env:JAVA_HOME"
Write-Host "ANDROID_HOME=$env:ANDROID_HOME"

npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

npx cap sync android
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Push-Location android
try {
  $task = if ($Variant -eq 'release') { 'assembleRelease' } else { 'assembleDebug' }
  .\gradlew.bat $task
  exit $LASTEXITCODE
} finally {
  Pop-Location
}
