#!/usr/bin/env bash
# =============================================================================
# Universal Media Downloader - Linux / macOS startup script
# Usage:  bash scripts/start-unix.sh
# =============================================================================
set -euo pipefail

step() { printf '\033[36m==> %s\033[0m\n' "$1"; }
note() { printf '    %s\n' "$1"; }

step "Checking Node.js"
if ! command -v node >/dev/null; then
  note "Node.js 20+ is required (https://nodejs.org)"; exit 1
fi
note "node $(node --version)"

step "Checking Python (required by the vendored yt-dlp zipapp)"
if command -v python3 >/dev/null; then
  note "python3 $(python3 --version | awk '{print $2}')"
else
  note "python3 not found. Install it (Debian/Ubuntu: sudo apt install python3) or set PYTHON_BIN."
fi

step "Installing npm dependencies"
npm install

step "Checking yt-dlp"
if [[ -f vendor/yt-dlp.pyz ]]; then
  note "vendored: vendor/yt-dlp.pyz"
else
  note "downloading vendor/yt-dlp.pyz"
  mkdir -p vendor
  curl -fsSL -o vendor/yt-dlp.pyz "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp"
  chmod +x vendor/yt-dlp.pyz
fi

step "Checking FFmpeg"
if [[ -x node_modules/ffmpeg-static/ffmpeg ]]; then
  note "node_modules/ffmpeg-static/ffmpeg"
elif command -v ffmpeg >/dev/null; then
  note "system ffmpeg"
else
  note "FFmpeg not found - merging/transcoding disabled until installed:"
  note "  Debian/Ubuntu : sudo apt install ffmpeg"
  note "  macOS         : brew install ffmpeg"
fi

if [[ ! -f .env ]]; then
  step "Creating .env from .env.example"
  cp .env.example .env
  note "Edit .env and set DATABASE_URL."
fi

step "Applying database schema (drizzle-kit push)"
npx drizzle-kit push

step "Building production bundle"
npm run build

step "Starting http://localhost:3000"
npm run start
