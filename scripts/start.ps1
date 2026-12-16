param(
    [int]$UiPort = 18766,
    [switch]$NoBrowser,
    [switch]$NoLlm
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

if (-not $NoLlm) {
    $llmOnline = $false
    foreach ($ep in @("http://127.0.0.1:1234/v1/models", "http://127.0.0.1:11434/api/tags")) {
        try { Invoke-RestMethod -Uri $ep -TimeoutSec 1 | Out-Null; $llmOnline = $true; break } catch {}
    }
    $lmsExe = Join-Path $env:USERPROFILE ".lmstudio\bin\lms.exe"
    if (-not $llmOnline -and (Test-Path $lmsExe)) {
        Write-Host "Auto-starting LM Studio local AI server in background..." -ForegroundColor Cyan
        Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", (Join-Path $PSScriptRoot "launch_lmstudio.ps1"), "-Profile", "auto" -WindowStyle Hidden
    }
}

$env:MAXVEL_UI_PORT = "$UiPort"
if (-not $NoBrowser) {
    Start-Job -ScriptBlock {
        param($Port)
        $url = "http://127.0.0.1:$Port"
        for ($i = 0; $i -lt 25; $i++) {
            Start-Sleep -Milliseconds 200
            try {
                $r = Invoke-WebRequest -Uri "$url/" -UseBasicParsing -TimeoutSec 1
                if ($r.StatusCode -eq 200) {
                    $edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
                    $chrome = "${env:ProgramFiles}\Google\Chrome\Application\chrome.exe"
                    if (Test-Path $edge) {
                        Start-Process -FilePath $edge -ArgumentList "--app=$url", "--window-size=1320,880"
                    } elseif (Test-Path $chrome) {
                        Start-Process -FilePath $chrome -ArgumentList "--app=$url", "--window-size=1320,880"
                    } else {
                        Start-Process $url
                    }
                    break
                }
            } catch {}
        }
    } -ArgumentList $UiPort | Out-Null
}
node $UiScript
