param(
    [ValidateSet("auto", "reflex", "vision")]
    [string]$Profile = "auto",
    [int]$ContextLength = 4096,
    [string]$Model = ""
)

$ErrorActionPreference = "Continue"
$LmsExe = Join-Path $env:USERPROFILE ".lmstudio\bin\lms.exe"
if (-not (Test-Path $LmsExe)) {
    Write-Error "LM Studio CLI not found at $LmsExe. Install LM Studio or start Ollama / llama.cpp instead."
    exit 1
}

Write-Host "Starting LM Studio local API server (:1234)..." -ForegroundColor Cyan
& $LmsExe server start 2>&1 | Out-Host

$listJson = & $LmsExe ls --json 2>$null
$installed = @()
if ($listJson) {
    try { $installed = @((($listJson -join "`n") | ConvertFrom-Json)) } catch {}
}

$chosen = $Model
if (-not $chosen -and $installed.Count -gt 0) {
    $llms = $installed | Where-Object { $_.type -eq "llm" -and $_.modelKey -notmatch "embed" }
    if ($Profile -eq "vision") {
        $chosen = ($llms | Where-Object { $_.vision -eq $true -or $_.modelKey -match "gemma-4|vl|vision|qwen3\.5-9b" } | Select-Object -First 1).modelKey
    }
    if (-not $chosen) {
        $chosen = ($llms | Sort-Object sizeBytes | Select-Object -First 1).modelKey
    }
}

if (-not $chosen) {
    Write-Warning "No local LLM found via lms ls. Load any model in LM Studio UI or run: lms get qwen/qwen3.5-4b"
    exit 0
}

& $LmsExe unload --all 2>&1 | Out-Host
$ident = if ($Profile -eq "vision") { "skydive-vision" } else { "skydive-reflex" }
Write-Host "Loading $chosen (context=$ContextLength, identifier=$ident)..." -ForegroundColor Yellow
& $LmsExe load $chosen -c $ContextLength --gpu max --identifier $ident -y 2>&1 | Out-Host
