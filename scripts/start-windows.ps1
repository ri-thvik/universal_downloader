# =============================================================================
# Universal Media Downloader - Windows PowerShell startup script
# Usage:  powershell -ExecutionPolicy Bypass -File scripts\start-windows.ps1
# =============================================================================

$ErrorActionPreference = "Stop"

function Write-Step($message) { Write-Host "==> $message" -ForegroundColor Cyan }
function Write-Warn2($message) { Write-Host "    $message" -ForegroundColor Yellow }

# 1. Node.js + npm
Write-Step "Checking Node.js"
try { $nodeVersion = (node --version) } catch { $nodeVersion = $null }
if (-not $nodeVersion) {
  Write-Warn2 "Node.js 20+ is required. Install from https://nodejs.org and re-run."
  exit 1
}
Write-Host "    node $nodeVersion"

# 2. Python (needed by the vendored yt-dlp zipapp)
Write-Step "Checking Python"
$python = $null
foreach ($candidate in @("python", "python3", "py")) {
  try { & $candidate --version | Out-Null; $python = $candidate; break } catch { }
}
if ($python) {
  Write-Host "    python: $python"
} else {
  Write-Warn2 "Python 3.9+ not found. yt-dlp based downloads need it: winget install -e --id Python.Python.3.12"
}

# 3. Dependencies
Write-Step "Installing npm dependencies"
npm install

# 4. yt-dlp
Write-Step "Checking yt-dlp"
if (Test-Path "vendor\yt-dlp.pyz") {
  Write-Host "    vendored: vendor\yt-dlp.pyz"
} else {
  Write-Warn2 "vendor\yt-dlp.pyz missing - downloading it now"
  New-Item -ItemType Directory -Force -Path vendor | Out-Null
  Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp" -OutFile "vendor\yt-dlp.pyz"
  Write-Host "    saved vendor\yt-dlp.pyz"
}

# 5. FFmpeg (ffmpeg-static ships a static binary via npm, so nothing to do here)
Write-Step "Checking FFmpeg"
if (Test-Path "node_modules\ffmpeg-static\ffmpeg.exe") {
  Write-Host "    node_modules\ffmpeg-static\ffmpeg.exe"
} elseif (Get-Command ffmpeg -ErrorAction SilentlyContinue) {
  Write-Host "    system ffmpeg"
} else {
  Write-Warn2 "FFmpeg not found. Merging/transcoding is disabled until installed:"
  Write-Warn2 "  choco install ffmpeg   OR   winget install -e --id Gyan.FFmpeg"
  Write-Warn2 "  then set FFMPEG_PATH and FFPROBE_PATH in .env"
}

# 6. Environment file
if (-not (Test-Path ".env")) {
  Write-Step "Creating .env from .env.example"
  Copy-Item ".env.example" ".env"
  Write-Warn2 "Edit .env and set DATABASE_URL to your PostgreSQL instance."
}

# 7. Database schema
Write-Step "Applying database schema (drizzle-kit push)"
npx drizzle-kit push

# 8. Build + start
Write-Step "Building production bundle"
npm run build

Write-Step "Starting http://localhost:3000"
npm run start
