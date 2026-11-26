# Compila el APK de depuración (Versión Windows / PowerShell).
param(
  [switch]$Release
)

$ROOT = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
$env:JAVA_HOME = "C:\Program Files\Java\jdk-21.0.10"
$env:ANDROID_HOME = "C:\Users\jeam\AppData\Local\Android\Sdk"

Push-Location (Join-Path $ROOT "android")
$gradleArgs = "assembleDebug"
if ($Release) { $gradleArgs = "assembleRelease" }
& $env:JAVA_HOME\bin\java -version 2>$null | Out-Null
Write-Host "Ejecutando: gradlew $gradleArgs" -ForegroundColor Yellow
& "$ROOT/android/gradlew.bat" $gradleArgs.Split(' ')

$apkDebug = Join-Path $ROOT "android\app\build\outputs\apk\debug\app-debug.apk"
$apkRelease = Join-Path $ROOT "android\app\build\outputs\apk\release\app-release.apk"
$apkPath = if ($Release) { $apkRelease } else { $apkDebug }

Write-Host ""
Write-Host "APK listo: $apkPath" -ForegroundColor Green
if (Test-Path $apkPath) {
  Get-ChildItem $apkPath
} else {
  Write-Warning "APK no encontrado en $apkPath"
}
Pop-Location
