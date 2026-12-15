param(
    [int]$UiPort = 18766,
    [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$DaemonExe = Join-Path $RepoRoot "bin\MaxVelocityDaemon.exe"
$UiScript = Join-Path $RepoRoot "ui\server_ui.mjs"

if (-not (Test-Path $DaemonExe)) {
    Write-Host "Binary not found. Running setup first..." -ForegroundColor Yellow
    & (Join-Path $PSScriptRoot "setup.ps1")
}

$daemonOk = $false
try {
    $h = Invoke-RestMethod -Uri "http://127.0.0.1:18765/health" -TimeoutSec 2
    if ($h.ok) { $daemonOk = $true }
} catch {}

if (-not $daemonOk) {
    Start-Process -FilePath $DaemonExe -WindowStyle Hidden
    for ($i = 0; $i -lt 20; $i++) {
        Start-Sleep -Milliseconds 250
        try {
            $h = Invoke-RestMethod -Uri "http://127.0.0.1:18765/health" -TimeoutSec 1
            if ($h.ok) { $daemonOk = $true; break }
        } catch {}
    }
    if (-not $daemonOk) { Write-Warning "MaxVelocityDaemon did not respond on :18765 in time." }
}

$env:MAXVEL_UI_PORT = "$UiPort"
if (-not $NoBrowser) {
    Start-Job -ScriptBlock {
        param($Port)
        for ($i = 0; $i -lt 25; $i++) {
            Start-Sleep -Milliseconds 200
            try {
                $r = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/" -UseBasicParsing -TimeoutSec 1
                if ($r.StatusCode -eq 200) { Start-Process "http://127.0.0.1:$Port"; break }
            } catch {}
        }
    } -ArgumentList $UiPort | Out-Null
}
node $UiScript
