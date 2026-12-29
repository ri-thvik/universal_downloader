import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import { AppError, classifyFailure } from '@/lib/core/errors';
import { logger } from '@/lib/core/logger';
import { binaries, limits } from '@/lib/core/config';

/**
 * Minimal, dependency-free runner for yt-dlp.
 *
 * The extractor is invoked with a fixed argv array (never a shell string), a
 * hard wall-clock timeout, and a truncated stdout buffer so large playlists
 * cannot exhaust memory.
 */

export interface YtDlpStatus {
  engine: 'yt-dlp';
  available: boolean;
  version?: string;
  detail?: string;
  ffmpeg?: boolean;
  ffmpegVersion?: string;
}

const MEMORY_CAP = 96 * 1024 * 1024; // stdout cap for `-J` metadata dumps

let cachedStatus: YtDlpStatus | null = null;

function argvFor(flags: string[]): { cmd: string; args: string[] } {
  if (binaries.ytDlpArchive) {
    return { cmd: binaries.python, args: [binaries.ytDlpArchive, ...flags] };
  }
  if (binaries.ytDlpSystem) {
    return { cmd: binaries.ytDlpSystem, args: [...flags] };
  }
  throw new AppError('ENGINE_UNAVAILABLE');
}

export function ytdlpInstalled(): boolean {
  return Boolean(binaries.ytDlpArchive || process.env.YTDLP_SYSTEM_BIN);
}

export function ffmpegAvailable(): boolean {
  return Boolean(binaries.ffmpeg);
}

async function run(cmd: string, args: string[], timeoutMs: number): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new AppError('TIMEOUT'));
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < MEMORY_CAP) stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < MEMORY_CAP) stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

/** Probes the extraction engine once per process (cheap, ~150 ms). */
export async function engineStatus(): Promise<YtDlpStatus> {
  if (cachedStatus && process.env.UMD_CACHE_ENGINE !== '0') return cachedStatus;
  const ffmpeg = ffmpegAvailable();
  let ffmpegVersion: string | undefined;
  if (ffmpeg) {
    try {
      const result = await run(binaries.ffmpeg as string, ['-version'], 8000);
      ffmpegVersion = result.stdout.split('\n')[0]?.split(' ')[2];
    } catch {
      ffmpegVersion = undefined;
    }
  }
  if (!ytdlpInstalled()) {
    cachedStatus = {
      engine: 'yt-dlp',
      available: false,
      ffmpeg,
      ffmpegVersion,
      detail: 'yt-dlp not found. Install it with `pip install yt-dlp` (or `python -m pip install --user yt-dlp` on Windows) and set YTDLP_PATH if it is not on PATH.',
    };
    return cachedStatus;
  }
  try {
    const { cmd, args } = argvFor(['--version']);
    const result = await run(cmd, args, 15_000);
    if (result.code !== 0) {
      cachedStatus = {
        engine: 'yt-dlp',
        available: false,
        ffmpeg,
        ffmpegVersion,
        detail: `yt-dlp exited with code ${result.code}: ${result.stderr.slice(0, 200)}`,
      };
      return cachedStatus;
    }
    cachedStatus = {
      engine: 'yt-dlp',
      available: true,
      version: result.stdout.trim().split('\n')[0],
      ffmpeg,
      ffmpegVersion,
    };
    return cachedStatus;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    cachedStatus = { engine: 'yt-dlp', available: false, ffmpeg, ffmpegVersion, detail };
    return cachedStatus;
  }
}

/** Common safety flags shared by metadata extraction and downloads. */
export function safetyFlags(options?: { limitRateKbps?: number; maxFilesize?: number }): string[] {
  const flags = [
    '--ignore-config',
    '--no-color',
    '--no-warnings',
    '--no-playlist',
    '--no-mtime',
    '--playlist-items',
    '1:12',
    '--socket-timeout',
    '20',
    '--retries',
    '3',
    '--fragment-retries',
    '5',
    '--concurrent-fragments',
    '4',
    '--no-overwrites',
    '--windows-filenames',
    '--trim-filenames',
    '150',
  ];
  if (limits.maxFileMb > 0) {
    flags.push('--max-filesize', String(Math.floor(options?.maxFilesize ?? limits.maxFileMb * 1024 * 1024)));
  }
  if (options?.limitRateKbps && options.limitRateKbps > 0) {
    flags.push('--limit-rate', `${options.limitRateKbps}K`);
  }
  return flags;
}

export interface YtDlpMetadata {
  json: Record<string, unknown>;
  raw: string;
}

/** Runs `yt-dlp -J` and parses the metadata document. */
export async function extractMetadata(url: string, limitRateKbps?: number): Promise<YtDlpMetadata> {
  const { cmd, args } = argvFor([...safetyFlags({ limitRateKbps }), '-J', url]);
  logger.debug('yt-dlp metadata extraction started', { cmd });
  const result = await run(cmd, args, limits.metadataTimeoutMs * 2);
  if (result.code !== 0 || !result.stdout.trim()) {
    const detail = result.stderr.trim() || result.stdout.trim() || 'unknown extractor error';
    logger.warn('yt-dlp metadata extraction failed', { detail: detail.slice(0, 400) });
    const { code } = classifyFailure(detail);
    throw new AppError(code, detail, 422);
  }
  try {
    const json = JSON.parse(result.stdout) as Record<string, unknown>;
    return { json, raw: '' };
  } catch (error) {
    throw new AppError('MEDIA_UNAVAILABLE', `metadata parse failed: ${(error as Error).message}`, 422);
  }
}

export interface DownloadOutcome {
  code: number;
  files: string[];
  log: string;
}

export interface DownloadSpawnOptions {
  url: string;
  outputTemplate: string;
  formatSelector?: string;
  limitRateKbps?: number;
  maxFilesize?: number;
  signal: AbortSignal;
  onLine: (line: string) => void;
}

/**
 * Spawns a download. yt-dlp writes its own `.part` files which is what makes
 * real pause/resume possible: re-running the same command with `--continue`
 * picks up where the previous process left off.
 */
export function spawnDownload(options: DownloadSpawnOptions): { done: Promise<DownloadOutcome>; child: ReturnType<typeof spawn> } {
  const { url, outputTemplate, formatSelector, limitRateKbps, maxFilesize, signal, onLine } = options;
  const { cmd, args } = argvFor([
    ...safetyFlags({ limitRateKbps, maxFilesize }),
    '--newline',
    '--continue',
    '--progress-template',
    'PROG|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s',
    ...(binaries.ffmpeg ? ['--ffmpeg-location', binaries.ffmpeg] : []),
    ...(formatSelector ? ['-f', formatSelector] : []),
    '-o',
    outputTemplate,
    url,
  ]);

  const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  let killed = false;

  const abortHandler = () => {
    killed = true;
    try {
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 3000);
    } catch {
      // process already gone
    }
  };
  signal.addEventListener('abort', abortHandler, { once: true });

  const pump = (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    log += text;
    if (log.length > MEMORY_CAP) log = log.slice(-MEMORY_CAP);
    for (const line of text.split(/\r?\n|\r/)) {
      if (line.trim()) onLine(line.trim());
    }
  };
  child.stdout.on('data', pump);
  child.stderr.on('data', pump);
  child.on('error', (error) => onLine(`__ERROR__ ${error.message}`));

  const done = new Promise<DownloadOutcome>((resolve, reject) => {
    child.on('close', (code) => {
      signal.removeEventListener('abort', abortHandler);
      const files = collectOutputFiles(outputTemplate);
      if (killed) {
        reject(new AppError('CANCELLED', 'process terminated by pause/cancel'));
        return;
      }
      if (code !== 0) {
        const detail = log.slice(-2000);
        const { code: errorCode, message } = classifyFailure(detail);
        reject(new AppError(errorCode, detail, 422));
        return;
      }
      if (!files.length) {
        reject(new AppError('MEDIA_UNAVAILABLE', 'extractor finished but produced no media file', 422));
        return;
      }
      resolve({ code: code ?? 0, files, log });
    });
  });

  return { done, child };
}

/** Lists non-partial files produced for a task output template. */
export function collectOutputFiles(outputTemplate: string): string[] {
  const dir = outputTemplate.replace(/[/\\][^/\\]*$/, '') || '.';
  const prefix = outputTemplate.split(/[/\\]/).pop() ?? '';
  const base = prefix.replace(/\.%\([^)]+\)s.*$/, '').replace(/\.%(ext)s$/, '');
  try {
    return fs
      .readdirSync(dir)
      .filter((name) => name.startsWith(base) && !name.endsWith('.part') && !name.endsWith('.ytdl') && !name.endsWith('.temp'))
      .map((name) => `${dir}/${name}`);
  } catch {
    return [];
  }
}

export function isPrivateHostname(hostname: string): boolean {
  if (net.isIP(hostname)) return false;
  return hostname === 'localhost';
}
