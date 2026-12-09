param(
    [switch]$Clean,
    [switch]$Run
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "==> [1/4] Stopping running codebuddy-desktop-manager.exe (if any)..." -ForegroundColor Cyan
Get-Process -Name "codebuddy-desktop-manager" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 300

Write-Host "==> [2/4] Pulling latest code (git pull)..." -ForegroundColor Cyan
git pull
if ($LASTEXITCODE -ne 0) {
    throw "git pull failed (exit code $LASTEXITCODE)"
}

if ($Clean) {
    Write-Host "==> Cleaning package build cache (-Clean)..." -ForegroundColor Yellow
    cargo clean -p codebuddy-desktop-manager --manifest-path src-tauri/Cargo.toml
}

Write-Host "==> [3/4] Building Release binary..." -ForegroundColor Cyan
cargo build --release --manifest-path src-tauri/Cargo.toml
if ($LASTEXITCODE -ne 0) {
    throw "cargo build failed (exit code $LASTEXITCODE)"
}

$srcExe = Join-Path $PSScriptRoot "src-tauri\target\release\codebuddy-desktop-manager.exe"
$dstExe = Join-Path $PSScriptRoot "codebuddy-desktop-manager.exe"

if (-not (Test-Path $srcExe)) {
    throw "Build artifact not found: $srcExe"
}

Write-Host "==> [4/4] Copying exe to project root..." -ForegroundColor Cyan
Copy-Item -Path $srcExe -Destination $dstExe -Force

$fi = Get-Item $dstExe
$sizeMb = [Math]::Round($fi.Length / 1MB, 2)
Write-Host ""
Write-Host "Build succeeded!" -ForegroundColor Green
Write-Host "Output: $dstExe ($sizeMb MB, $($fi.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss')))" -ForegroundColor Green

if ($Run) {
    Write-Host "==> Launching codebuddy-desktop-manager.exe..." -ForegroundColor Cyan
    Start-Process -FilePath $dstExe
}
