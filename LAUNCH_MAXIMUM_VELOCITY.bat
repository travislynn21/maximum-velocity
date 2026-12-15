@echo off
cd /d "%~dp0"
echo Starting Maximum Velocity Command Center...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start.ps1"
if %ERRORLEVEL% NEQ 0 pause
