@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0build-win.ps1" %*
if errorlevel 1 (
    echo.
    echo [ERROR] Build failed. Press any key to close...
    pause >nul
    exit /b 1
)
echo.
echo Press any key to close...
pause >nul
