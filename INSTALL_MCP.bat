@echo off
cd /d "%~dp0"
echo ============================================
echo   Maximum Velocity - 1-Click MCP Installer
echo ============================================
node "%~dp0cli\install_mcp.mjs" --client all
if %ERRORLEVEL% NEQ 0 (
  echo.
  echo [INFO] No supported AI clients auto-detected, or an error occurred.
  echo Supported clients: LM Studio, Claude Desktop, Cursor, Windsurf.
  pause
  exit /b %ERRORLEVEL%
)
echo.
echo Done! Restart LM Studio / Claude Desktop / Cursor / Windsurf to activate all 12 Maximum Velocity MCP tools.
pause
