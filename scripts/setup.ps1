$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot

Write-Host "=== Maximum Velocity Setup ===" -ForegroundColor Cyan
Write-Host "[1/2] Installing Node.js MCP dependencies..." -ForegroundColor Yellow
Push-Location $RepoRoot
try {
    npm install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw "npm install failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}

Write-Host "[2/2] Building native Windows MaxVelocityDaemon (.NET)..." -ForegroundColor Yellow
$Proj = Join-Path $RepoRoot "daemon\MaxVelocityDaemon.csproj"
$OutDir = Join-Path $RepoRoot "bin"
dotnet build $Proj -c Release -o $OutDir
if ($LASTEXITCODE -ne 0) { throw "dotnet build failed with exit code $LASTEXITCODE" }

Write-Host "Setup complete. Binary: $OutDir\MaxVelocityDaemon.exe" -ForegroundColor Green
