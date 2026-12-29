# Universal Media Downloader

An all-in-one, production-quality media download manager. Paste a link, the platform is detected automatically, the
**real** available formats are listed, and the download runs server-side with byte-accurate progress, pause/resume,
FFmpeg conversion, history and settings.

> **Ethics first.** Only publicly accessible or explicitly authorised media is fetched. The app never bypasses DRM,
> paywalls, private accounts, age gates or platform security. Where a platform offers no permitted download mechanism,
> the UI says so instead of showing a button that silently fails.

---

## 1. Feature overview

| Area | What is implemented |
| --- | --- |
| Platforms | YouTube (+ Shorts/Music), Instagram (+ Reels/carousels), Pinterest, X (Twitter), Facebook, Reddit, TikTok, Vimeo, Dailymotion, Twitch, SoundCloud, Imgur, Bilibili, Streamable, Loom, Archive.org, Bandcamp, Mastodon, Bluesky **plus any direct media URL** (19 adapters + 1 direct adapter) |
| Detection | Debounced client-side hint + authoritative server-side hostname → adapter routing (`src/lib/platforms/registry.ts`) |
| Video | Only resolutions the extractor actually reports (2160p → 360p), MP4/WebM/MKV/MOV targets, `original` = stream copy (no re-encode) |
| Audio | MP3, M4A, AAC, WAV, FLAC, OPUS, OGG; 320/256/192/128 kbps or best; extraction through FFmpeg |
| Images | JPG/JPEG/PNG/WebP/original, original resolution, preview, one-click save |
| Progress | Real progress: `yt-dlp` progress template + FFmpeg `-progress` parsing + counted bytes for direct streams. Nothing is simulated |
| Queue | Concurrency limit (1–6), pause/resume/cancel/retry, speed, ETA, size, failure reasons |
| Batch | Up to 25 URLs per request, shared output format, per-item rejection report, retry of failures |
| Processing | FFmpeg/FFprobe: stream copy remux, x264/VP9 transcode, audio extraction, image conversion, thumbnail extraction, metadata inspection, size estimation |
| Persistence | PostgreSQL + Drizzle ORM (`download_tasks`, `app_settings`); history pruning; settings survive restarts |
| Realtime | Server-Sent Events at `/api/events` with automatic client reconciliation |
| Security | URL validation, SSRF/DNS guards, host allowlist, safe filenames, path-traversal guards, size caps, rate limits, timeouts, no shell interpolation, no secrets in responses |
| Support | Optional “Support the Developer” (Razorpay) link in the footer, settings and About page — never intrusive, never blocking |

## 2. Architecture

```
src/
  app/                          Next.js App Router (React 19 + TypeScript + Tailwind v4)
    page.tsx                    Dashboard: stats, analyser, queue, recent history
    batch/ downloads/ history/ settings/ about/   other pages
    api/                        REST + SSE endpoints (see docs/API.md)
      analyze/ download/ download/batch/ download/[taskId]/{,cancel,retry,pause,resume,file}
      downloads/ settings/ events/ platforms/ health/
  components/                   UI: app shell, analyser, task list, batch, settings, support, primitives
  db/                           Drizzle client + schema
  lib/
    core/                       config, errors, logger, security (SSRF/filenames), rate limiting
    platforms/                  registry + adapters (yt-dlp mapper, direct HTTP, oEmbed fallback)
    media/ffmpeg.ts             FFmpeg/FFprobe integration (probe, convert, thumbnails, estimates)
    downloads/                  engine (queue, workers, progress), store (Drizzle persistence), types
  tests/                        45 automated tests (harness included, no test framework required)
scripts/
  start-windows.ps1             Windows PowerShell: deps → yt-dlp → schema → build → run
  start-unix.sh                 Linux/macOS equivalent
  smoke.ts                      Live end-to-end engine test (real network)
vendor/yt-dlp.pyz               Vendored yt-dlp (2026.12.12)
media/downloads                 Finished files        (configurable, never exposed to the browser)
media/temp                      Scratch + conversion  (auto-swept every 15 min)
docs/API.md                     Endpoint reference
```

### Why Next.js instead of “FastAPI + Vite”?

The deployment target for this project is a single Node.js/PostgreSQL runtime, so the whole stack (React frontend +
TypeScript backend) lives in one Next.js application: one process, one build, one health check, real streaming
downloads. The layering is deliberately the same as a separated stack — `lib/platforms` (adapters), `lib/downloads`
(workers), `lib/media` (FFmpeg), `app/api` (REST) — so extracting the backend into a FastAPI service later means moving
`lib/platforms` + `lib/downloads` behind an HTTP boundary; the UI and the API contract (`docs/API.md`) stay unchanged.

## 3. Requirements

* **Node.js 20+** (22 recommended) and npm
* **PostgreSQL 14+** (any instance; SQLite is not used by this build — see §7 for the SQLite variant)
* **Python 3.9+** — required by the vendored `vendor/yt-dlp.pyz` (a standalone `yt-dlp` binary works too)
* **FFmpeg + FFprobe** — bundled automatically through npm (`ffmpeg-static`, `ffprobe-static`); system installs work as well
* ~200 MB free space for dependencies + scratch space for downloads

## 4. Installation

### Windows (PowerShell)

```powershell
# 1. Get the code and enter the folder
git clone <your-repo-url> universal-media-downloader
cd universal-media-downloader

# 2. Install Node dependencies (also installs ffmpeg-static + ffprobe-static)
npm install

# 3. Download the yt-dlp zipapp
New-Item -ItemType Directory -Force -Path vendor | Out-Null
Invoke-WebRequest -UseBasicParsing `
  -Uri "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp" `
  -OutFile "vendor\yt-dlp.pyz"

# 4. Create the environment file
Copy-Item .env.example .env
notepad .env        # set DATABASE_URL

# 5. Create the tables
npx drizzle-kit push

# 6. Run (development)
npm run dev         # http://localhost:3000

# --- or one-shot production ---
npm run build
npm run start
```

Everything above is automated by:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start-windows.ps1
```

### Linux / macOS

```bash
git clone <your-repo-url> universal-media-downloader
cd universal-media-downloader

npm install

mkdir -p vendor
curl -fsSL -o vendor/yt-dlp.pyz "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp"
chmod +x vendor/yt-dlp.pyz

cp .env.example .env
$EDITOR .env                    # set DATABASE_URL

npx drizzle-kit push

npm run dev                     # development
# or
npm run build && npm run start  # production
```

One-shot: `bash scripts/start-unix.sh`

### FFmpeg installation

`npm install` already places a static build in `node_modules/ffmpeg-static/ffmpeg` and
`node_modules/ffprobe-static/bin/<platform>/<arch>/ffprobe`, which the app picks up automatically. If you prefer a
system FFmpeg, install it and (optionally) point the env vars at it:

| Platform | Command |
| --- | --- |
| Debian/Ubuntu | `sudo apt update && sudo apt install ffmpeg` |
| Fedora | `sudo dnf install ffmpeg` |
| macOS (Homebrew) | `brew install ffmpeg` |
| Windows (winget) | `winget install -e --id Gyan.FFmpeg` |
| Windows (Chocolatey) | `choco install ffmpeg` |

Without FFmpeg the app still downloads streams, but merging separate video/audio tracks, audio extraction and format
conversion are disabled and the UI shows a banner explaining it.

### yt-dlp installation

`vendor/yt-dlp.pyz` is used automatically (needs `python3` / `python` on `PATH`). Alternatives:

```bash
pip install -U yt-dlp                     # system binary (set YTDLP_SYSTEM_BIN=yt-dlp or leave default)
python -m pip install --user -U yt-dlp    # Windows user install
```

## 5. Environment configuration

Copy `.env.example` → `.env`. Everything except `DATABASE_URL` has a sensible default.

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | – | PostgreSQL connection string (**required**) |
| `DOWNLOADS_DIR` | `<project>/media/downloads` | Where finished files are written |
| `TEMP_DIR` | `<project>/media/temp` | Scratch space + logs |
| `FFMPEG_PATH` / `FFPROBE_PATH` | auto-detected | Explicit binary paths |
| `YTDLP_PATH` | `vendor/yt-dlp.pyz` | yt-dlp zipapp |
| `YTDLP_SYSTEM_BIN` | `yt-dlp` | System yt-dlp fallback |
| `PYTHON_BIN` | `python3` (`python` on Windows) | Interpreter for the zipapp |
| `MAX_DOWNLOAD_SIZE_MB` | `2048` | Hard cap per file |
| `MAX_CONCURRENT_DOWNLOADS` | `3` | Worker cap (also clamped by the settings UI) |
| `MAX_BATCH_ITEMS` | `25` | URLs per batch request |
| `ANALYZE_RATE_LIMIT` / `DOWNLOAD_RATE_LIMIT` | `20` / `40` | Per-IP requests per window |
| `RATE_WINDOW_MS` | `60000` | Rate-limit window |
| `DOWNLOAD_TIMEOUT_MS` / `CONVERSION_TIMEOUT_MS` | `3600000` / `1800000` | Wall-clock budgets |
| `HISTORY_LIMIT` | `500` | Finished rows kept |
| `LOG_LEVEL` / `LOG_TO_FILE` | `info` / `1` | Logging control |

No API keys are required, none are hardcoded, and no secrets are ever sent to the browser.

## 6. Running, testing and verifying

```bash
npm run dev                        # development server on :3000
npm run build && npm run start     # production server on :3000
npm run lint                       # eslint
npm run typecheck                  # tsc --noEmit
npx tsx src/tests/run.ts           # 45 automated tests (offline, no platform calls)
npx tsx scripts/smoke.ts           # LIVE end-to-end engine test (real downloads)
curl localhost:3000/api/health     # {"ok":true,...}
```

`scripts/smoke.ts` proves the engine for real: it analyses a YouTube URL, downloads the best MP4 (yt-dlp + FFmpeg
merge), extracts a 128 kbps MP3, and streams a direct image file. Verified output from this workspace:

```
video : completed Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster).mp4  245,601,456 bytes
audio : completed Rick Astley - Never Gonna Give You Up (Official Video) (audio).mp3        3,409,677 bytes
image : completed Sample photograph.png                                                        9,525 bytes
```

### Optional desktop packaging (Electron or Tauri)

The web app is the product; a desktop shell is optional and only needs to point at the local server:

* **Electron**: `npm i -D electron electron-builder`, then a `main.js` that spawns `npm run start` (or the built server)
  and opens a `BrowserWindow` on `http://localhost:3000`; configure `electron-builder` for Windows/macOS/Linux
  installers.
* **Tauri (Rust, much smaller binary)**: `npm create tauri-app@latest`, point `build.devUrl`/`build.frontendDist` at the
  Next.js server, keep the Node/FFmpeg/yt-dlp backend running as a sidecar process.

Because every feature is already reachable over the REST/SSE API in `docs/API.md`, the desktop shell is a thin wrapper —
no application code changes are required.

## 7. Database notes (SQLite variant)

The shipped build targets PostgreSQL (matching the platform runtime). To run locally without Postgres, use Drizzle's
SQLite driver:

```bash
npm i better-sqlite3
# src/db/index.ts  ->  drizzle(better-sqlite3(process.env.SQLITE_PATH ?? 'data/app.db'))
# src/db/schema.ts ->  import from 'drizzle-orm/sqlite-core' (uuid → text, jsonb → text, doublePrecision → real)
npx drizzle-kit push
```

All repository access goes through `src/lib/downloads/store.ts` and `src/lib/settings.ts`, so those two files are the
only places that need touching.

## 8. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Banner “Media extraction engine unavailable” | `vendor/yt-dlp.pyz` missing or Python not found. Re-download it (§4) and ensure `python3 --version` works; or install the system `yt-dlp` and set `YTDLP_SYSTEM_BIN`. |
| Banner “FFmpeg not detected” | Install FFmpeg (§FFmpeg installation) or set `FFMPEG_PATH`/`FFPROBE_PATH`. Merging and conversion stay disabled until then. |
| “This item is private or requires an account login” | Expected: private/members-only/age-gated media is never accessed. |
| “This platform does not provide a permitted download mechanism” | The platform offers no compliant download for that item; nothing is faked. |
| `DATABASE_URL is required` / tables missing | Create `.env` from `.env.example` and run `npx drizzle-kit push`. |
| 429 responses | Per-IP rate limits (`ANALYZE_RATE_LIMIT`, `DOWNLOAD_RATE_LIMIT`). Raise them or wait for the window. |
| “The file exceeds the configured maximum download size” | Raise `MAX_DOWNLOAD_SIZE_MB`. |
| Downloads stop after a server restart | In-flight tasks are marked failed on startup with a clear message; press **Retry** (paused downloads resume from the partial file when the host supports ranges). |
| Conversion fails | Check `media/temp/app.log` for the FFmpeg detail; try `original` container or another output format. |
| Disk full | The engine checks free space before publishing and refuses to fill the disk (`STORAGE_FULL`). |

Technical details are logged to `media/temp/app.log` (single line, secrets redacted) and never returned to clients.

## 9. Security model

* **URL validation** — protocol allowlist (http/https), no credentials, sane hostnames, length caps.
* **SSRF protection** — DNS resolution is checked before every outbound request; loopback/private/link-local/unique-local
  and multicast ranges are rejected; redirects are re-validated hop by hop (`redirect: 'manual'`).
* **Host routing** — platform adapters only run for their registered hosts; unknown hosts are handled by the direct
  adapter, which additionally verifies the response is actual media.
* **No shell execution** — `yt-dlp` and FFmpeg are spawned with fixed argv arrays; user input never reaches a shell.
* **Safe filenames** — titles are sanitised, reserved Windows device names handled, and every write goes through
  `safeJoin()`, which refuses to escape the storage directory. Served filenames always come from the database.
* **Limits** — per-file and per-response size caps, request timeouts, conversion timeouts, concurrency caps, per-IP rate
  limits, bounded history.
* **Cleanup** — cancelled/failed tasks delete their temp files; a sweep removes scratch older than two hours.
* **Least exposure** — responses contain no paths, no binary locations, no stack traces; failures map to a fixed error
  vocabulary (`src/lib/core/errors.ts`).

## 10. Feature checklist

**Complete:** platform registry & 20 adapters · URL validation/detection · real format discovery · video/audio/image
downloads · quality & container selection · batch queue · concurrency control · pause/resume/cancel/retry · real-time SSE
progress · FFmpeg merge/extraction/conversion · thumbnail + metadata inspection · size estimation · PostgreSQL history &
settings · dark/light responsive UI · security hardening · error handling · rate limiting · 45 automated tests ·
Windows/Linux/macOS start scripts · documentation.

**Deliberate limitations (not TODOs):** no DRM circumvention, no private/paywalled access, no cookie jar for logged-in
scraping (add an authorised `--cookies` integration yourself if you own the account), in-process rate limiter/queue
(single Node instance — move to Redis/BullMQ for a fleet), no Telegram/Spotify/Netflix (no permitted mechanism or DRM).

## 11. Support the developer

Enjoying the application? This project takes time and effort to build and maintain. If you find it useful, consider
supporting its development — every contribution is appreciated.

* Page: <https://pages.razorpay.com/steeve> (opens in a new tab from the footer, Settings and the About page)
* Completely optional: every feature stays free and unrestricted.
* No payment information is collected, stored or processed by this app — everything happens on Razorpay's page.
* No pop-ups, no auto-redirects, no fake success states, no pressure.
#   u n i v e r s a l _ d o w n l o a d e r  
 