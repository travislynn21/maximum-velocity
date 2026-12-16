$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot

Write-Host "=== Maximum Velocity Setup ===" -ForegroundColor Cyan
Write-Host "[1/3] Installing Node.js dependencies..." -ForegroundColor Yellow
Push-Location $RepoRoot
try {
    npm install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw "npm install failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}

Write-Host "[2/3] Ensuring quantized Whisper neural voice model (ggml-base.en-q5_1.bin ~57 MB)..." -ForegroundColor Yellow
$ModelDir = Join-Path $RepoRoot "models"
$ModelPath = Join-Path $ModelDir "ggml-base.en-q5_1.bin"
$ModelUrl = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en-q5_1.bin"
if (-not (Test-Path $ModelPath) -or ((Get-Item $ModelPath).Length -lt 40000000)) {
    New-Item -ItemType Directory -Force -Path $ModelDir | Out-Null
    $tmpModel = "$ModelPath.tmp"
    Remove-Item -Force -ErrorAction SilentlyContinue $tmpModel
    $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
    if ($curl) {
        & $curl.Source -L --fail --retry 3 -o $tmpModel $ModelUrl
        if ($LASTEXITCODE -ne 0) { throw "Whisper model download failed with exit code $LASTEXITCODE" }
    } else {
        Invoke-WebRequest -Uri $ModelUrl -OutFile $tmpModel -MaximumRedirection 5
    }
    if (-not (Test-Path $tmpModel) -or ((Get-Item $tmpModel).Length -lt 40000000)) {
        throw "Downloaded Whisper model looks incomplete."
    }
    Move-Item -Force $tmpModel $ModelPath
    Write-Host "Whisper model ready: $ModelPath" -ForegroundColor Green
} else {
    Write-Host "Whisper model already present: $ModelPath" -ForegroundColor Gray
}

Write-Host "[3/3] Detecting .NET SDK and building MaxVelocityDaemon..." -ForegroundColor Yellow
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
