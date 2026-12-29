import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '@/lib/core/errors';
import { logger } from '@/lib/core/logger';
import { binaries, limits } from '@/lib/core/config';

/**
 * FFmpeg / FFprobe integration.
 *
 * All invocations use fixed argv arrays (no shell interpolation), wall-clock
 * timeouts, and streaming progress parsing so the UI can show real conversion
 * progress. When the binaries are missing every helper degrades gracefully and
 * the download engine falls back to stream passthrough (no re-encoding).
 */

export const AUDIO_TARGETS = new Set(['mp3', 'm4a', 'aac', 'wav', 'flac', 'opus', 'ogg']);
export const VIDEO_TARGETS = new Set(['mp4', 'webm', 'mkv', 'mov']);
export const IMAGE_TARGETS = new Set(['jpg', 'jpeg', 'png', 'webp']);

export interface MediaProbe {
  durationSeconds: number | null;
  sizeBytes: number | null;
  container: string | null;
  hasVideo: boolean;
  hasAudio: boolean;
  width: number | null;
  height: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  bitrate: number | null;
}

export function isAvailable(): boolean {
  return Boolean(binaries.ffmpeg && binaries.ffprobe);
}

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

function run(cmd: string, args: string[], timeoutMs: number, onStdout?: (line: string) => void): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(cmd)) {
      reject(new AppError('CONVERSION_FAILED', `${path.basename(cmd)} is not installed`));
      return;
    }
    let stdout = '';
    let stderr = '';
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new AppError('TIMEOUT'));
    }, timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stdout += text;
      if (onStdout) {
        for (const line of text.split(/\r?\n|\r/)) if (line.trim()) onStdout(line.trim());
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 512_000) stderr = stderr.slice(-256_000);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

export async function probeMedia(filePath: string): Promise<MediaProbe> {
  if (!binaries.ffprobe) throw new AppError('CONVERSION_FAILED', 'ffprobe is not installed');
  const { code, stdout, stderr } = await run(
    binaries.ffprobe,
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    limits.conversionTimeoutMs,
  );
  if (code !== 0) throw new AppError('CONVERSION_FAILED', stderr.slice(-400) || 'ffprobe failed');
  let parsed: {
    streams?: {
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      duration?: string;
    }[];
    format?: { duration?: string; size?: string; format_name?: string; bit_rate?: string };
  };
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new AppError('CONVERSION_FAILED', 'ffprobe returned unreadable output');
  }
  const streams = parsed.streams ?? [];
  const video = streams.find((stream) => stream.codec_type === 'video');
  const audio = streams.find((stream) => stream.codec_type === 'audio');
  return {
    durationSeconds: parsed.format?.duration ? Math.round(Number(parsed.format.duration)) : video?.duration ? Math.round(Number(video.duration)) : null,
    sizeBytes: parsed.format?.size ? Number(parsed.format.size) : null,
    container: parsed.format?.format_name?.split(',')[0] ?? null,
    hasVideo: Boolean(video),
    hasAudio: Boolean(audio),
    width: video?.width ?? null,
    height: video?.height ?? null,
    videoCodec: video?.codec_name ?? null,
    audioCodec: audio?.codec_name ?? null,
    bitrate: parsed.format?.bit_rate ? Number(parsed.format.bit_rate) : null,
  };
}

export interface ConvertOptions {
  target: string;
  bitrateKbps?: number;
  height?: number;
  compress?: boolean;
  onProgress?: (fraction: number) => void;
  durationSeconds?: number | null;
  timeoutMs?: number;
}

const AUDIO_CODEC_ARGS: Record<string, (bitrate?: number) => string[]> = {
  mp3: (b) => ['-c:a', 'libmp3lame', '-b:a', `${b ?? 320}k`],
  m4a: (b) => ['-c:a', 'aac', '-b:a', `${b ?? 256}k`],
  aac: (b) => ['-c:a', 'aac', '-b:a', `${b ?? 256}k`],
  wav: () => ['-c:a', 'pcm_s16le'],
  flac: () => ['-c:a', 'flac', '-compression_level', '5'],
  opus: (b) => ['-c:a', 'libopus', '-b:a', `${b ?? 160}k`],
  ogg: () => ['-c:a', 'libvorbis', '-q:a', '6'],
};

const REMUXABLE = new Set(['mp4', 'mov', 'm4v', 'mkv', 'webm', 'ts', 'flv', 'avi']);

function buildVideoArgs(target: string, source: MediaProbe, options: ConvertOptions): string[] {
  const canRemux =
    REMUXABLE.has(target) &&
    REMUXABLE.has(source.container ?? '') &&
    source.hasAudio &&
    !options.height &&
    !options.compress &&
    source.videoCodec !== 'vp8' && source.videoCodec !== 'vp9';

  if (canRemux) {
    // Preserve original quality: stream copy, no re-encode.
    return ['-c', 'copy', '-movflags', '+faststart'];
  }
  const needsTranscodeVideo = !REMUXABLE.has(target) || Boolean(options.height) || Boolean(options.compress) || !source.hasVideo;
  const videoArgs = needsTranscodeVideo
    ? [
        '-c:v',
        target === 'webm' ? 'libvpx-vp9' : 'libx264',
        ...(target === 'webm' ? ['-crf', '34', '-b:v', '0', '-row-mt', '1'] : ['-preset', 'veryfast', '-crf', options.compress ? '26' : '20']),
        ...(options.height ? ['-vf', `scale=-2:${options.height}`] : []),
      ]
    : ['-c:v', 'copy'];
  const audioArgs = source.hasAudio ? (target === 'webm' ? ['-c:a', 'libopus', '-b:a', '160k'] : ['-c:a', 'aac', '-b:a', `${options.bitrateKbps ?? 192}k`]) : [];
  return [...videoArgs, ...audioArgs, ...(target === 'mp4' ? ['-movflags', '+faststart'] : [])];
}

export interface ConversionResult {
  outputPath: string;
  sizeBytes: number;
  probe: MediaProbe | null;
}

/** Converts / transcodes a file to the requested container. */
export async function convertMedia(inputPath: string, outputPath: string, options: ConvertOptions): Promise<ConversionResult> {
  if (!binaries.ffmpeg) throw new AppError('CONVERSION_FAILED', 'ffmpeg is not installed');
  const target = options.target.toLowerCase();
  const probe = await safeProbe(inputPath);
  const args: string[] = ['-hide_banner', '-nostdin', '-y', '-i', inputPath];

  if (AUDIO_TARGETS.has(target)) {
    args.push('-vn', ...(AUDIO_CODEC_ARGS[target] ?? AUDIO_CODEC_ARGS.mp3)(options.bitrateKbps));
    args.push('-map_metadata', '0', '-map', '0:a:0');
  } else if (VIDEO_TARGETS.has(target)) {
    args.push(...buildVideoArgs(target, probe ?? emptyProbe(), options));
  } else if (IMAGE_TARGETS.has(target)) {
    args.push('-frames:v', '1', '-q:v', '2');
  } else {
    throw new AppError('UNSUPPORTED_FORMAT', `target container "${target}" is not supported`);
  }

  args.push('-progress', 'pipe:1', '-nostats', outputPath);

  const total = options.durationSeconds ?? probe?.durationSeconds ?? null;
  const started = Date.now();
  const { code, stderr } = await run(
    binaries.ffmpeg,
    args,
    options.timeoutMs ?? limits.conversionTimeoutMs,
    (line) => {
      if (!options.onProgress) return;
      const match = line.match(/^out_time_us=(\d+)$/);
      if (match && total) {
        const seconds = Number(match[1]) / 1_000_000;
        options.onProgress(Math.max(0, Math.min(0.99, seconds / total)));
        return;
      }
      const ms = line.match(/^out_time_ms=(\d+)$/);
      if (ms && total) {
        options.onProgress(Math.max(0, Math.min(0.99, Number(ms[1]) / 1_000_000 / total)));
      }
    },
  );
  if (code !== 0 || !fs.existsSync(outputPath)) {
    logger.warn('ffmpeg conversion failed', { target, detail: stderr.slice(-500) });
    throw new AppError('CONVERSION_FAILED', stderr.slice(-400) || `ffmpeg exited with code ${code}`);
  }
  const size = fs.statSync(outputPath).size;
  logger.info('ffmpeg conversion finished', { target, seconds: (Date.now() - started) / 1000, size });
  return { outputPath, sizeBytes: size, probe };
}

/** Extracts a poster frame; used for thumbnail generation of downloaded media. */
export async function generateThumbnail(inputPath: string, outputPath: string, atSeconds = 1): Promise<boolean> {
  if (!binaries.ffmpeg) return false;
  try {
    const { code } = await run(
      binaries.ffmpeg,
      ['-hide_banner', '-nostdin', '-y', '-ss', String(atSeconds), '-i', inputPath, '-frames:v', '1', '-q:v', '4', outputPath],
      45_000,
    );
    return code === 0 && fs.existsSync(outputPath);
  } catch {
    return false;
  }
}

async function safeProbe(inputPath: string): Promise<MediaProbe | null> {
  try {
    return await probeMedia(inputPath);
  } catch {
    return null;
  }
}

function emptyProbe(): MediaProbe {
  return {
    durationSeconds: null,
    sizeBytes: null,
    container: null,
    hasVideo: true,
    hasAudio: true,
    width: null,
    height: null,
    videoCodec: null,
    audioCodec: null,
    bitrate: null,
  };
}

/** Rough size estimate used by the UI before a download starts. */
export function estimateTargetSize(format: {
  sizeBytes?: number;
  kind: 'video' | 'audio' | 'image';
  abr?: number;
  height?: number;
}, target: string, durationSeconds?: number | null): number | undefined {
  if (format.sizeBytes) return format.sizeBytes;
  if (!durationSeconds) return undefined;
  const seconds = durationSeconds;
  if (AUDIO_TARGETS.has(target)) {
    const bitrate = (target === 'wav' || target === 'flac' ? 1411 : (format.abr ?? 192)) * 1000;
    return Math.round((bitrate * seconds) / 8);
  }
  if (target === 'webm') return Math.round((seconds * 2_500_000) / 8);
  return Math.round((seconds * 4_200_000) / 8);
}
