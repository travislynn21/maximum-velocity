@echo off
cd /d "%~dp0"
echo ============================================
echo   Maximum Velocity - First Time Setup
echo ============================================
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup.ps1"
if %ERRORLEVEL% NEQ 0 (
  echo.
  echo [ERROR] Setup failed. Check Node.js and .NET SDK above.
  pause
  exit /b %ERRORLEVEL%
)
echo.
echo Setup finished! You can now double-click LAUNCH_MAXIMUM_VELOCITY.bat
pause
