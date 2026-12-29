import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function num(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function firstExisting(candidates: (string | undefined)[], what: string): string | undefined {
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      // ignore stat errors and keep probing
    }
  }
  if (process.env.UMD_DEBUG === '1') {
    console.warn(`[config] ${what} binary not found in: ${candidates.filter(Boolean).join(', ')}`);
  }
  return undefined;
}

const projectRoot = process.cwd();

/** Directory that keeps finished downloads (never exposed to the browser). */
export const downloadsDir = path.resolve(
  process.env.DOWNLOADS_DIR ?? path.join(projectRoot, 'media', 'downloads'),
);

/** Scratch space for in-flight downloads and conversion output. */
export const tempDir = path.resolve(process.env.TEMP_DIR ?? path.join(projectRoot, 'media', 'temp'));

const nodeModules = path.join(projectRoot, 'node_modules');

export const binaries = {
  ffmpeg: firstExisting(
    [
      process.env.FFMPEG_PATH,
      path.join(nodeModules, 'ffmpeg-static', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'),
      '/usr/bin/ffmpeg',
      '/usr/local/bin/ffmpeg',
      '/opt/homebrew/bin/ffmpeg',
      '/snap/bin/ffmpeg',
      'C:\\ffmpeg\\bin\\ffmpeg.exe',
    ],
    'ffmpeg',
  ),
  ffprobe: firstExisting(
    [
      process.env.FFPROBE_PATH,
      path.join(
        nodeModules,
        'ffprobe-static',
        'bin',
        process.platform,
        os.arch(),
        process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe',
      ),
      '/usr/bin/ffprobe',
      '/usr/local/bin/ffprobe',
      '/opt/homebrew/bin/ffprobe',
    ],
    'ffprobe',
  ),
  /** Vendored yt-dlp zipapp; requires a Python 3.9+ interpreter at runtime. */
  ytDlpArchive: firstExisting(
    [
      process.env.YTDLP_PATH,
      path.join(projectRoot, 'vendor', 'yt-dlp.pyz'),
      path.join(projectRoot, 'vendor', 'yt-dlp'),
    ],
    'yt-dlp',
  ),
  python: process.env.PYTHON_BIN ?? (process.platform === 'win32' ? 'python' : 'python3'),
  ytDlpSystem: process.env.YTDLP_SYSTEM_BIN ?? (process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp'),
};

export const limits = {
  /** Hard cap for a single downloaded file, in megabytes. */
  maxFileMb: num(process.env.MAX_DOWNLOAD_SIZE_MB, 2048),
  /** Hard cap for metadata responses, in megabytes. */
  maxMetadataMb: num(process.env.MAX_METADATA_SIZE_MB, 12),
  /** Per-request timeout for outbound metadata requests. */
  metadataTimeoutMs: num(process.env.METADATA_TIMEOUT_MS, 15_000),
  /** Wall-clock budget for one download task. */
  downloadTimeoutMs: num(process.env.DOWNLOAD_TIMEOUT_MS, 60 * 60 * 1000),
  /** Wall-clock budget for one ffmpeg conversion. */
  conversionTimeoutMs: num(process.env.CONVERSION_TIMEOUT_MS, 30 * 60 * 1000),
  /** Maximum concurrent download tasks (also configurable at runtime). */
  maxConcurrency: num(process.env.MAX_CONCURRENT_DOWNLOADS, 3),
  /** Maximum URLs accepted by the batch endpoint. */
  maxBatchItems: num(process.env.MAX_BATCH_ITEMS, 25),
  /** Rate limit: analyze requests per window per client. */
  analyzeRate: num(process.env.ANALYZE_RATE_LIMIT, 20),
  /** Rate limit: download submissions per window per client. */
  downloadRate: num(process.env.DOWNLOAD_RATE_LIMIT, 40),
  rateWindowMs: num(process.env.RATE_WINDOW_MS, 60_000),
  /** Maximum stored download history rows (oldest pruned). */
  historyLimit: num(process.env.HISTORY_LIMIT, 500),
} as const;

export const app = {
  name: 'Universal Media Downloader',
  version: '1.0.0',
  supportUrl: 'https://pages.razorpay.com/steeve',
  host: os.hostname(),
  node: process.version,
} as const;

export function ensureStorageDirs(): void {
  for (const dir of [downloadsDir, tempDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export const maxFileBytes = Math.floor(limits.maxFileMb * 1024 * 1024);
