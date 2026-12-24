# lpad — EKD Digital Launchpad CLI installer for Windows (PowerShell)
# One-line install (run in PowerShell as current user — no admin required):
#   irm https://raw.githubusercontent.com/ekddigital/lpad-cli/main/install.ps1 | iex

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$Repo    = if ($env:LPAD_CLI_REPO) { $env:LPAD_CLI_REPO } else { "ekddigital/lpad-cli" }
# The release this script installs, and the SHA-256 of its bin/lpad.js.
$Release = "v0.4.0"
$ReleaseSha256 = "c71fc4fbf3f4a6a69cd2df2d6f0d049d84c107d624ddf7942d046e03e616db3b"
$Ref = if ($env:LPAD_VERSION) { $env:LPAD_VERSION } else { $Release }
$Sha256 = if ($env:LPAD_SHA256) {
    $env:LPAD_SHA256
} elseif ($Repo -eq "ekddigital/lpad-cli" -and $Ref -eq $Release) {
    $ReleaseSha256
} else {
    throw "Set LPAD_SHA256 when you change LPAD_CLI_REPO or LPAD_VERSION."
}
$RawBase = "https://raw.githubusercontent.com/$Repo/$Ref"
$InstallDir = if ($env:LPAD_INSTALL_DIR) { $env:LPAD_INSTALL_DIR } else {
    Join-Path $HOME ".lpad\bin"
}

function Write-Step($msg) { Write-Host "  -> $msg" -ForegroundColor Cyan }
function Write-Ok($msg)   { Write-Host "  OK: $msg" -ForegroundColor Green }
# throw, not exit: under "irm | iex", exit would close the user's window.
function Write-Err($msg)  { throw $msg }

# ── Require Node.js ──────────────────────────────────────────────────────────
try { $nodeVersion = (node --version 2>&1) } catch { $nodeVersion = $null }
if (-not $nodeVersion -or -not ($nodeVersion -match "^v(\d+)")) {
    Write-Err "Node.js >= 20 is required. Download from https://nodejs.org/"
}
$nodeMajor = [int]$Matches[1]
if ($nodeMajor -lt 20) {
    Write-Err "Node.js >= 20 required (found $nodeVersion). Download from https://nodejs.org/"
}

Write-Host ""
Write-Host "Installing lpad (EKD Digital Launchpad CLI)..." -ForegroundColor White

# ── Download lpad.mjs ─────────────────────────────────────────────────────────
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

$jsUrl   = "$RawBase/bin/lpad.js"
$jsPath  = Join-Path $InstallDir "lpad.mjs"
$cmdPath = Join-Path $InstallDir "lpad.cmd"

Write-Step "Downloading $jsUrl"
$tmpPath = "$jsPath.download"
try {
    Invoke-WebRequest -Uri $jsUrl -OutFile $tmpPath -UseBasicParsing
} catch {
    Write-Err "Failed to download lpad.mjs: $_"
}
$actual = (Get-FileHash -Algorithm SHA256 -Path $tmpPath).Hash
if ($actual -ne $Sha256) {
    Remove-Item -Force $tmpPath
    Write-Err "Checksum mismatch, nothing was installed. Expected $Sha256, got $actual."
}
Move-Item -Force -Path $tmpPath -Destination $jsPath
Write-Ok "Downloaded and checked $jsPath"

# ── Write lpad.cmd wrapper ───────────────────────────────────────────────────
# .cmd wrapper so 'lpad' works in cmd.exe, PowerShell, and Windows Terminal
@"
@echo off
node "%~dp0lpad.mjs" %*
"@ | Set-Content -Encoding ASCII -Path $cmdPath
Write-Ok "Created $cmdPath"

# ── Add InstallDir to user PATH (permanent) ───────────────────────────────────
$userPath = [System.Environment]::GetEnvironmentVariable("PATH", "User")
if ($userPath -notlike "*$InstallDir*") {
    [System.Environment]::SetEnvironmentVariable(
        "PATH",
        "$InstallDir;$userPath",
        "User"
    )
    Write-Ok "Added $InstallDir to your PATH (User scope)"
    Write-Host ""
    Write-Host "  NOTE: Restart your terminal (or open a new one) for PATH to take effect." -ForegroundColor Yellow
} else {
    Write-Ok "$InstallDir already in PATH"
}

Write-Host ""
Write-Host "Done! Run: lpad --help" -ForegroundColor Green
Write-Host ""
