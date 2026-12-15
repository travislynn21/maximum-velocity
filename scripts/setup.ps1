$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot

Write-Host "=== Maximum Velocity Setup ===" -ForegroundColor Cyan
Write-Host "[1/2] Installing Node.js dependencies..." -ForegroundColor Yellow
Push-Location $RepoRoot
try {
    npm install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw "npm install failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}

Write-Host "[2/2] Detecting .NET SDK and building MaxVelocityDaemon..." -ForegroundColor Yellow
$sdks = & dotnet --list-sdks 2>$null
$majors = @()
foreach ($line in $sdks) {
    if ($line -match '^(\d+)\.') { $majors += [int]$Matches[1] }
}
$bestMajor = ($majors | Where-Object { $_ -ge 8 } | Sort-Object -Descending | Select-Object -First 1)
if (-not $bestMajor) { throw "No .NET 8/9/10 SDK found. Install .NET Desktop SDK from https://dotnet.microsoft.com/download" }
$tfm = "net$bestMajor.0-windows"
Write-Host "Using TargetFramework: $tfm" -ForegroundColor Gray

$Proj = Join-Path $RepoRoot "daemon\MaxVelocityDaemon.csproj"
$OutDir = Join-Path $RepoRoot "bin"
dotnet build $Proj -c Release -p:TargetFramework=$tfm -o $OutDir
if ($LASTEXITCODE -ne 0) { throw "dotnet build failed with exit code $LASTEXITCODE" }

Write-Host "Setup complete. Binary: $OutDir\MaxVelocityDaemon.exe" -ForegroundColor Green
