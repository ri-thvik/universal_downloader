import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import { ensureStorageDirs, limits, maxFileBytes, tempDir, downloadsDir } from '@/lib/core/config';
import { AppError, errorMessages } from '@/lib/core/errors';
import { logger } from '@/lib/core/logger';
import { assertPublicDns, extFromMime, extensionFor, safeJoin, sanitizeFilename, validatePublicUrl } from '@/lib/core/security';
import {
  AUDIO_TARGETS,
  IMAGE_TARGETS,
  VIDEO_TARGETS,
  convertMedia,
  isAvailable as isFfmpegReady,
  probeMedia,
} from '@/lib/media/ffmpeg';
import { analyzeUrl } from '@/lib/platforms';
import { platformLabel } from '@/lib/platforms/registry';
import { spawnDownload } from '@/lib/platforms/ytdlp';
import { getSettings, type AppConfig } from '@/lib/settings';
import type { DownloadTaskRow } from '@/db/schema';
import {
  createTask,
  getTaskRow,
  patchTask,
  pruneHistory,
  recoverInterrupted,
  takeNextQueued,
  toPublicTask,
} from './store';
import type { PublicTask, TaskEvent } from './types';

/**
 * Download engine: queue, concurrency, real progress, pause/resume/cancel,
 * FFmpeg post-processing and temporary file hygiene.
 *
 * Progress comes from actual bytes written to disk (direct streams) or from
 * yt-dlp's machine readable progress template — never simulated.
 */

interface Runtime {
  controller: AbortController;
  paused: boolean;
  cancelled: boolean;
  tempDirPath: string;
  tempFiles: string[];
  snapshot: PublicTask;
  lastPersist: number;
  window: { time: number; bytes: number }[];
  lastBytes: number;
}

export interface SubmitInput {
  url: string;
  platform?: string;
  platformLabel?: string;
  mediaType?: 'video' | 'audio' | 'image';
  title?: string;
  author?: string | null;
  thumbnail?: string | null;
  durationSeconds?: number | null;
  formatId?: string | null;
  outputFormat?: string;
  quality?: string;
  batchId?: string | null;
  totalBytes?: number | null;
}

const PROGRESS_TEMPLATE_PREFIX = 'PROG|';

function uniqueFileName(dir: string, base: string, ext: string): string {
  const safeExt = extensionFor(ext);
  let candidate = `${base}.${safeExt}`;
  let counter = 2;
  for (;;) {
    const target = safeJoin(dir, candidate);
    if (!fs.existsSync(target)) return candidate;
    candidate = `${base} (${counter}).${safeExt}`;
    counter += 1;
    if (counter > 999) return `${base}-${Date.now()}.${safeExt}`;
  }
}

function freeDiskBytes(): number | null {
  try {
    const stats = fs.statfsSync(downloadsDir);
    return Number(stats.bavail) * Number(stats.bsize);
  } catch {
    return null;
  }
}

class DownloadEngine {
  private runtime = new Map<string, Runtime>();
  private listeners = new Set<(event: TaskEvent) => void>();
  private scheduling = false;
  private initialised = false;
  private sweepTimer: NodeJS.Timeout | undefined;
  private settingsCache: AppConfig | null = null;

  init(): void {
    if (this.initialised) return;
    this.initialised = true;
    ensureStorageDirs();
    void recoverInterrupted().then(() => pruneHistory());
    void this.sweepTemp();
    this.sweepTimer = setInterval(() => void this.sweepTemp(), 15 * 60 * 1000);
    if (typeof this.sweepTimer.unref === 'function') this.sweepTimer.unref();
    void this.schedule();
  }

  dispose(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.initialised = false;
  }

  subscribe(listener: (event: TaskEvent) => void): () => void {
    this.init();
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Applies new settings without restarting workers. */
  async applySettings(settings: AppConfig): Promise<void> {
    this.settingsCache = settings;
    if (settings.maxConcurrentDownloads <= this.activeCount()) {
      // Nothing to shrink right now; the scheduler simply stops spawning more.
      return;
    }
    void this.schedule();
  }

  private emit(event: TaskEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        logger.debug('listener failed', { error: (error as Error).message });
      }
    }
  }

  private emitTask(row: DownloadTaskRow | undefined, snapshot?: PublicTask): void {
    if (snapshot) {
      this.emit({ type: 'update', tasks: [snapshot] });
      return;
    }
    if (!row) return;
    this.emit({ type: 'update', tasks: [toPublicTask(row)] });
  }

  /** Creates a queued task and wakes the scheduler. */
  async submit(input: SubmitInput): Promise<PublicTask> {
    this.init();
    const settings = await getSettings();
    const { url } = validatePublicUrl(input.url);
    const outputFormat = (input.outputFormat ?? settings.defaultVideoFormat).toLowerCase();
    const row = await createTask({
      sourceUrl: url.toString(),
      platform: input.platform ?? 'direct',
      platformLabel: input.platformLabel ?? platformLabel(input.platform ?? 'direct'),
      mediaType: input.mediaType ?? 'video',
      title: input.title ?? null,
      author: input.author ?? null,
      thumbnail: input.thumbnail ?? null,
      durationSeconds: input.durationSeconds ?? null,
      formatId: input.formatId ?? null,
      outputFormat,
      quality: input.quality ?? settings.preferredQuality,
      status: 'queued',
      phase: 'queued',
      totalBytes: input.totalBytes ?? null,
      batchId: input.batchId ?? null,
      meta: input.totalBytes ? { expectedBytes: input.totalBytes } : null,
    });
    this.emitTask(row);
    void this.schedule();
    logger.info('task queued', { id: row.id, platform: row.platform, format: outputFormat });
    return toPublicTask(row);
  }

  private async schedule(): Promise<void> {
    this.init();
    if (this.scheduling) return;
    this.scheduling = true;
    try {
      for (;;) {
        const settings = this.settingsCache ?? (await getSettings());
        const concurrency = Math.max(1, Math.min(settings.maxConcurrentDownloads, limits.maxConcurrency));
        const running = [...this.runtime.values()].filter((entry) => !entry.paused && !entry.cancelled).length;
        if (running >= concurrency) return;
        const next = await takeNextQueued();
        if (!next || this.runtime.has(next.id)) {
          if (!next) return;
          continue;
        }
        // Mark as claimed immediately so a concurrent schedule() call skips it.
        await patchTask(next.id, { status: 'downloading', phase: 'resolving', startedAt: new Date() });
        void this.runTask({ ...next, status: 'downloading', phase: 'resolving' });
      }
    } catch (error) {
      logger.error('scheduler failure', { error: (error as Error).message });
    } finally {
      this.scheduling = false;
    }
  }

  private createRuntime(row: DownloadTaskRow): Runtime {
    const snapshot = toPublicTask(row);
    return {
      controller: new AbortController(),
      paused: false,
      cancelled: false,
      tempDirPath: path.join(tempDir, `umd-${row.id}`),
      tempFiles: [],
      snapshot,
      lastPersist: 0,
      window: [],
      lastBytes: 0,
    };
  }

  private async runTask(row: DownloadTaskRow): Promise<void> {
    const runtime = this.createRuntime(row);
    this.runtime.set(row.id, runtime);
    const startedAt = Date.now();
    this.emitTask(undefined, runtime.snapshot);
    logger.info('task started', { id: row.id, platform: row.platform });
    try {
      const finalFile = row.platform === 'direct' ? await this.runDirect(row, runtime) : await this.runExtractor(row, runtime);
      if (runtime.cancelled) throw new AppError('CANCELLED');

      // Storage checks before publishing the file.
      const free = freeDiskBytes();
      const size = fs.statSync(finalFile).size;
      if (free !== null && free < size + 25 * 1024 * 1024) {
        throw new AppError('STORAGE_FULL', `only ${Math.round(free / 1024 / 1024)} MB free`);
      }

      const base = sanitizeFilename(row.title ?? row.author ?? 'download', 'download');
      const ext = path.extname(finalFile).slice(1).toLowerCase() || row.outputFormat;
      const name = uniqueFileName(downloadsDir, base, ext);
      const target = safeJoin(downloadsDir, name);
      await fsp.rename(finalFile, target).catch(async () => {
        await fsp.copyFile(finalFile, target);
        await fsp.unlink(finalFile).catch(() => undefined);
      });

      const completed = await patchTask(row.id, {
        status: 'completed',
        phase: 'done',
        progress: 1,
        downloadedBytes: size,
        totalBytes: size,
        speedBps: Math.round(size / Math.max(1, (Date.now() - startedAt) / 1000)),
        etaSeconds: 0,
        fileName: name,
        errorMessage: null,
        errorCode: null,
        completedAt: new Date(),
      });
      runtime.snapshot = { ...runtime.snapshot, ...(completed ? toPublicTask(completed) : {}), fileName: name };
      this.emitTask(undefined, runtime.snapshot);
      logger.info('task completed', { id: row.id, file: name, size });
      void pruneHistory();
    } catch (error) {
      await this.handleFailure(row, runtime, error);
    } finally {
      this.cleanupTemp(runtime);
      this.runtime.delete(row.id);
      void this.schedule();
    }
  }

  private async handleFailure(row: DownloadTaskRow, runtime: Runtime, error: unknown): Promise<void> {
    if (runtime.paused) {
      const patched = await patchTask(row.id, { status: 'paused', phase: null, speedBps: null, etaSeconds: null });
      runtime.snapshot = patched ? toPublicTask(patched) : { ...runtime.snapshot, status: 'paused' };
      this.emitTask(undefined, runtime.snapshot);
      logger.info('task paused', { id: row.id });
      return;
    }
    if (runtime.cancelled) {
      const patched = await patchTask(row.id, { status: 'cancelled', phase: null, speedBps: null, etaSeconds: null, progress: 0 });
      runtime.snapshot = patched ? toPublicTask(patched) : { ...runtime.snapshot, status: 'cancelled' };
      this.emitTask(undefined, runtime.snapshot);
      logger.info('task cancelled', { id: row.id });
      return;
    }
    const appError = error instanceof AppError ? error : new AppError('MEDIA_UNAVAILABLE', (error as Error)?.message);
    logger.warn('task failed', { id: row.id, code: appError.code, detail: appError.detail?.slice(0, 300) });
    const patched = await patchTask(row.id, {
      status: 'failed',
      phase: null,
      errorCode: appError.code,
      errorMessage: appError.message,
      speedBps: null,
      etaSeconds: null,
      completedAt: new Date(),
    });
    runtime.snapshot = patched ? toPublicTask(patched) : runtime.snapshot;
    this.emitTask(undefined, runtime.snapshot);
  }

  // ---------------------------------------------------------------- extraction

  private async runExtractor(row: DownloadTaskRow, runtime: Runtime): Promise<string> {
    await fsp.mkdir(runtime.tempDirPath, { recursive: true });
    const settings = await getSettings();
    const outputTemplate = path.join(runtime.tempDirPath, 'media.%(ext)s');
    // When only audio is requested there is no reason to pull the video track.
    const selector =
      row.formatId && row.formatId !== 'direct'
        ? row.formatId
        : AUDIO_TARGETS.has(row.outputFormat)
          ? 'bestaudio/best'
          : 'bestvideo*+bestaudio/best';
    const mergeFormat = VIDEO_TARGETS.has(row.outputFormat) ? row.outputFormat : undefined;

    const { done, child } = spawnDownload({
      url: row.sourceUrl,
      outputTemplate,
      formatSelector: selector,
      limitRateKbps: settings.bandwidthLimitKbps,
      maxFilesize: maxFileBytes,
      signal: runtime.controller.signal,
      onLine: (line) => this.handleExtractorLine(row, runtime, line),
    });
    runtime.tempFiles.push(outputTemplate);

    await patchTask(row.id, { status: 'downloading', phase: 'downloading' });
    const outcome = await done.catch(async (error: unknown) => {
      void child;
      throw error;
    });
    if (runtime.paused || runtime.cancelled) throw new AppError(runtime.paused ? 'CANCELLED' : 'CANCELLED');

    const produced = outcome.files
      .map((file) => ({ file, size: fs.statSync(file).size }))
      .sort((a, b) => b.size - a.size)[0];
    if (!produced) throw new AppError('MEDIA_UNAVAILABLE', 'extractor produced no output');

    await patchTask(row.id, {
      downloadedBytes: produced.size,
      totalBytes: produced.size,
      progress: 1,
      phase: 'finalizing',
      title: row.title ?? sanitizeFilename(path.basename(produced.file, path.extname(produced.file)), 'download'),
    });
    return this.postProcess(row, runtime, produced.file);
  }

  private handleExtractorLine(row: DownloadTaskRow, runtime: Runtime, line: string): void {
    if (line.startsWith(PROGRESS_TEMPLATE_PREFIX)) {
      const [, bytes, total, estimate, speed, eta] = line.split('|');
      const downloaded = Number(bytes);
      const totalBytes = Number(total) || Number(estimate) || runtime.snapshot.totalBytes || null;
      const speedBps = Number(speed) || null;
      const etaSeconds = Number(eta) || null;
      if (Number.isFinite(downloaded)) {
        this.updateProgress(row.id, runtime, {
          downloadedBytes: Math.max(0, Math.round(downloaded)),
          totalBytes: totalBytes ?? null,
          speedBps,
          etaSeconds,
          progress: totalBytes ? Math.min(0.99, downloaded / totalBytes) : runtime.snapshot.progress,
        });
      }
      return;
    }
    if (/^\[Merger\]/i.test(line) || /^\[ExtractAudio\]/i.test(line)) {
      void patchTask(row.id, { status: 'converting', phase: 'converting' });
      runtime.snapshot = { ...runtime.snapshot, status: 'converting', phase: 'converting' };
      this.emitTask(undefined, runtime.snapshot);
      return;
    }
    if (/^\[download\] Destination/i.test(line)) {
      return;
    }
    if (/^__ERROR__/i.test(line)) {
      logger.debug('extractor stream error', { id: row.id, line: line.slice(0, 200) });
    }
    if (/ERROR:/i.test(line)) {
      logger.debug('extractor error line', { id: row.id, line: line.slice(0, 300) });
    }
  }

  private async postProcess(row: DownloadTaskRow, runtime: Runtime, producedFile: string): Promise<string> {
    const target = row.outputFormat.toLowerCase();
    const producedExt = path.extname(producedFile).slice(1).toLowerCase();
    if (!isFfmpegReady() || target === 'original' || target === producedExt || target === producedExt.replace('oga', 'ogg')) {
      return producedFile;
    }

    let probe = null;
    try {
      probe = await probeMedia(producedFile);
    } catch {
      probe = null;
    }

    const needsAudioExtraction = AUDIO_TARGETS.has(target);
    const needsVideoTranscode = VIDEO_TARGETS.has(target) && producedExt !== target;
    const needsImageConvert = IMAGE_TARGETS.has(target) && producedExt !== target;
    if (!needsAudioExtraction && !needsVideoTranscode && !needsImageConvert) return producedFile;

    await patchTask(row.id, { status: 'converting', phase: 'converting', progress: 0 });
    runtime.snapshot = { ...runtime.snapshot, status: 'converting', phase: 'converting', progress: 0 };
    this.emitTask(undefined, runtime.snapshot);

    const outputPath = path.join(runtime.tempDirPath, `converted.${target}`);
    const bitrate = Number((row.quality ?? '').match(/(\d+)\s*kbps/i)?.[1]) || undefined;
    let lastReported = 0;
    const result = await convertMedia(producedFile, outputPath, {
      target,
      bitrateKbps: bitrate,
      durationSeconds: probe?.durationSeconds ?? row.durationSeconds,
      compress: row.quality === 'compressed',
      onProgress: (fraction) => {
        const now = Date.now();
        if (now - lastReported < 600) return;
        lastReported = now;
        this.updateProgress(row.id, runtime, { progress: Math.min(0.99, fraction) }, true);
      },
    });
    await fsp.unlink(producedFile).catch(() => undefined);
    return result.outputPath;
  }

  // -------------------------------------------------------------- direct files

  private async runDirect(row: DownloadTaskRow, runtime: Runtime): Promise<string> {
    await fsp.mkdir(runtime.tempDirPath, { recursive: true });
    const { url } = validatePublicUrl(row.sourceUrl);
    await assertPublicDns(url.hostname);
    const settings = await getSettings();
    // Ask the server what it is actually serving so "original" keeps the real
    // container rather than a guess derived from the URL.
    const headResponse = await this.openStream(url.toString(), 0, runtime.controller.signal, 0, 'HEAD');
    const probedType = headResponse.headers.get('content-type');
    await headResponse.body?.cancel().catch(() => undefined);
    const requested =
      row.outputFormat === 'original' ? (extFromMime(probedType) ?? row.outputFormat) : row.outputFormat;
    const ext = extensionFor(requested);
    const filePath = safeJoin(runtime.tempDirPath, `media.${ext}`);
    runtime.tempFiles.push(filePath);

    const resumeBytes = fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
    const response = await this.openStream(url.toString(), resumeBytes, runtime.controller.signal);
    const contentType = response.headers.get('content-type');
    const declaredLength = Number(response.headers.get('content-length'));
    const totalBytes = Number.isFinite(declaredLength) && declaredLength > 0 ? declaredLength + resumeBytes : (row.totalBytes ?? null);

    if (totalBytes && totalBytes > maxFileBytes) {
      throw new AppError('SIZE_LIMIT', `remote file is ${Math.round(totalBytes / 1024 / 1024)} MB`);
    }
    if (freeDiskBytes() !== null && totalBytes && (freeDiskBytes() as number) < totalBytes + 25 * 1024 * 1024) {
      throw new AppError('STORAGE_FULL');
    }

    await patchTask(row.id, { status: 'downloading', phase: 'downloading', totalBytes });
    runtime.snapshot = { ...runtime.snapshot, status: 'downloading', phase: 'downloading', totalBytes };
    this.emitTask(undefined, runtime.snapshot);

    if (!response.body) throw new AppError('NETWORK_ERROR', 'empty response body');
    const stream = Readable.fromWeb(response.body as unknown as NodeWebReadableStream<Uint8Array>);
    const out = fs.createWriteStream(filePath, { flags: resumeBytes > 0 ? 'a' : 'w' });
    const limitBytesPerSecond = settings.bandwidthLimitKbps > 0 ? settings.bandwidthLimitKbps * 1024 : 0;

    await new Promise<void>((resolve, reject) => {
      let received = resumeBytes;
      let settled = false;
      const abortHandler = () => {
        if (settled) return;
        settled = true;
        stream.destroy();
        out.end(() => reject(new AppError('CANCELLED')));
      };
      runtime.controller.signal.addEventListener('abort', abortHandler, { once: true });

      stream.on('error', (error) => {
        if (settled) return;
        settled = true;
        out.end(() => reject(new AppError('NETWORK_ERROR', error.message)));
      });
      out.on('error', (error: NodeJS.ErrnoException) => {
        if (settled) return;
        settled = true;
        reject(new AppError(error.code === 'ENOSPC' ? 'STORAGE_FULL' : 'NETWORK_ERROR', error.message));
      });

      let lastRateCheck = Date.now();
      let bytesSinceCheck = 0;
      stream.on('data', (chunk: Buffer) => {
        if (settled) return;
        received += chunk.byteLength;
        bytesSinceCheck += chunk.byteLength;
        if (received > maxFileBytes) {
          settled = true;
          stream.destroy();
          out.end(() => reject(new AppError('SIZE_LIMIT')));
          return;
        }
        out.write(chunk);
        const progress = totalBytes ? Math.min(0.99, received / totalBytes) : 0;
        this.updateProgress(row.id, runtime, {
          downloadedBytes: received,
          totalBytes,
          progress,
          speedBps: null,
          etaSeconds: null,
        });
        if (limitBytesPerSecond > 0) {
          const elapsed = Date.now() - lastRateCheck;
          if (elapsed >= 200) {
            const allowed = (limitBytesPerSecond * elapsed) / 1000;
            if (bytesSinceCheck > allowed) {
              const waitMs = ((bytesSinceCheck - allowed) / limitBytesPerSecond) * 1000;
              stream.pause();
              setTimeout(() => {
                lastRateCheck = Date.now();
                bytesSinceCheck = 0;
                stream.resume();
              }, waitMs);
            }
          }
        }
      });
      stream.on('end', () => {
        if (settled) return;
        settled = true;
        out.end(() => {
          runtime.controller.signal.removeEventListener('abort', abortHandler);
          resolve();
        });
      });
    });

    const size = fs.statSync(filePath).size;
    if (size <= 0) throw new AppError('MEDIA_UNAVAILABLE', 'remote server returned an empty file');
    await patchTask(row.id, { downloadedBytes: size, totalBytes: size, progress: 1, phase: 'finalizing' });
    // An explicit conversion target (jpg/png/webp/mp4/…) is honoured here too.
    return this.postProcess(row, runtime, filePath);
  }

  /** Opens a media stream, validating every redirect hop against the SSRF guard. */
  private async openStream(
    url: string,
    resumeBytes: number,
    externalSignal?: AbortSignal,
    depth = 0,
    method: 'GET' | 'HEAD' = 'GET',
  ): Promise<Response> {
    if (depth > 5) throw new AppError('NETWORK_ERROR', 'too many redirects');
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new AppError('BLOCKED_HOST');
    await assertPublicDns(parsed.hostname);
    const controller = new AbortController();
    const forwardAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', forwardAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), limits.downloadTimeoutMs);
    try {
      const response = await fetch(parsed, {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'user-agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
          'accept-language': 'en-US,en;q=0.9',
          accept: '*/*',
          ...(resumeBytes > 0 ? { range: `bytes=${resumeBytes}-` } : {}),
        },
      });
      clearTimeout(timer);
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) throw new AppError('NETWORK_ERROR', 'redirect without location');
        await response.body?.cancel();
        return this.openStream(new URL(location, parsed).toString(), resumeBytes, externalSignal, depth + 1);
      }
      if (response.status >= 400) {
        await response.body?.cancel();
        if (response.status === 404) throw new AppError('MEDIA_UNAVAILABLE', 'remote file not found');
        if (response.status === 403) throw new AppError('PERMISSION_UNAVAILABLE');
        if (response.status === 429) throw new AppError('RATE_LIMITED', undefined, 429);
        throw new AppError('NETWORK_ERROR', `remote server replied ${response.status}`);
      }
      if (resumeBytes > 0 && response.status !== 206) {
        logger.debug('server ignored range request, restarting from scratch', { status: response.status });
      }
      externalSignal?.removeEventListener('abort', forwardAbort);
      return response;
    } catch (error) {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', forwardAbort);
      if (error instanceof AppError) throw error;
      if ((error as Error).name === 'AbortError') throw new AppError('TIMEOUT');
      throw new AppError('NETWORK_ERROR', (error as Error).message);
    }
  }

  // ------------------------------------------------------------- task controls

  private updateProgress(
    taskId: string,
    runtime: Runtime,
    patch: Partial<Pick<PublicTask, 'downloadedBytes' | 'totalBytes' | 'progress' | 'speedBps' | 'etaSeconds'>>,
    force = false,
  ): void {
    const now = Date.now();
    runtime.snapshot = { ...runtime.snapshot, ...patch, status: runtime.snapshot.status === 'converting' ? 'converting' : 'downloading' };
    if (!force && now - runtime.lastPersist < 900) {
      this.emitTask(undefined, runtime.snapshot);
      return;
    }
    runtime.lastPersist = now;
    const speed = this.computeSpeed(runtime);
    const merged = {
      downloadedBytes: runtime.snapshot.downloadedBytes,
      totalBytes: runtime.snapshot.totalBytes,
      progress: runtime.snapshot.progress,
      speedBps: patch.speedBps ?? speed ?? null,
      etaSeconds: patch.etaSeconds ?? null,
    };
    void patchTask(taskId, merged).then((row) => {
      if (row) runtime.snapshot = toPublicTask(row);
      this.emitTask(undefined, runtime.snapshot);
    }).catch((error) => logger.debug('progress persist failed', { error: (error as Error).message }));
    this.emitTask(undefined, runtime.snapshot);
  }

  private computeSpeed(runtime: Runtime): number | null {
    const now = Date.now();
    runtime.window.push({ time: now, bytes: runtime.snapshot.downloadedBytes });
    while (runtime.window.length > 24) runtime.window.shift();
    const first = runtime.window[0];
    if (!first || now - first.time < 800) return runtime.snapshot.speedBps ?? null;
    const deltaBytes = runtime.snapshot.downloadedBytes - first.bytes;
    const deltaSeconds = (now - first.time) / 1000;
    if (deltaSeconds <= 0 || deltaBytes <= 0) return null;
    return Math.round(deltaBytes / deltaSeconds);
  }

  async pause(taskId: string): Promise<PublicTask> {
    this.init();
    const runtime = this.runtime.get(taskId);
    if (!runtime) throw new AppError('TASK_NOT_FOUND', 'only running tasks can be paused', 409);
    runtime.paused = true;
    runtime.controller.abort();
    const row = await getTaskRow(taskId);
    if (!row) throw new AppError('TASK_NOT_FOUND', undefined, 404);
    await patchTask(taskId, { status: 'paused', phase: null, speedBps: null, etaSeconds: null });
    const patched = await getTaskRow(taskId);
    this.emitTask(patched);
    return toPublicTask(patched ?? row);
  }

  async resume(taskId: string): Promise<PublicTask> {
    const row = await getTaskRow(taskId);
    if (!row) throw new AppError('TASK_NOT_FOUND', undefined, 404);
    if (row.status !== 'paused' && row.status !== 'failed' && row.status !== 'cancelled') {
      throw new AppError('VALIDATION', 'only paused or failed tasks can be resumed', 409);
    }
    const patched = await patchTask(taskId, {
      status: 'queued',
      phase: 'queued',
      errorCode: null,
      errorMessage: null,
      progress: 0,
    });
    this.emitTask(patched ?? row);
    void this.schedule();
    return toPublicTask(patched ?? row);
  }

  async cancel(taskId: string): Promise<PublicTask> {
    this.init();
    const runtime = this.runtime.get(taskId);
    const row = await getTaskRow(taskId);
    if (!row) throw new AppError('TASK_NOT_FOUND', undefined, 404);
    if (runtime) {
      runtime.cancelled = true;
      runtime.controller.abort();
      // give the process a moment to die before cleaning temp files
      await new Promise((resolve) => setTimeout(resolve, 400));
      this.cleanupTemp(runtime);
    } else if (row.status === 'queued') {
      const patched = await patchTask(taskId, { status: 'cancelled', phase: null, progress: 0, speedBps: null, etaSeconds: null });
      this.emitTask(patched ?? row);
      return toPublicTask(patched ?? row);
    } else {
      throw new AppError('VALIDATION', 'this task is not running and cannot be cancelled', 409);
    }
    const patched = await patchTask(taskId, { status: 'cancelled', phase: null, progress: 0, speedBps: null, etaSeconds: null });
    this.emitTask(patched ?? row);
    logger.info('task cancelled by user', { id: taskId });
    return toPublicTask(patched ?? row);
  }

  async retry(taskId: string): Promise<PublicTask> {
    const row = await getTaskRow(taskId);
    if (!row) throw new AppError('TASK_NOT_FOUND', undefined, 404);
    const patched = await patchTask(taskId, {
      status: 'queued',
      phase: 'queued',
      attempt: row.attempt + 1,
      errorCode: null,
      errorMessage: null,
      speedBps: null,
      etaSeconds: null,
      completedAt: null,
      startedAt: null,
    });
    this.emitTask(patched ?? row);
    void this.schedule();
    logger.info('task requeued', { id: taskId, attempt: row.attempt + 1 });
    return toPublicTask(patched ?? row);
  }

  /** Removes every temporary artefact for a finished/cancelled/failed task. */
  private cleanupTemp(runtime: Runtime): void {
    for (const file of runtime.tempFiles) {
      fsp.unlink(file).catch(() => undefined);
    }
    fsp.rm(runtime.tempDirPath, { recursive: true, force: true }).catch((error) =>
      logger.debug('temp cleanup failed', { error: (error as Error).message }),
    );
  }

  /** Deletes stale scratch files (crash leftovers, abandoned conversions). */
  private async sweepTemp(): Promise<void> {
    try {
      const settings = await getSettings();
      if (!settings.autoClearTemp) return;
      const entries = await fsp.readdir(tempDir, { withFileTypes: true });
      const cutoff = Date.now() - 2 * 60 * 60 * 1000;
      for (const entry of entries) {
        const full = path.join(tempDir, entry.name);
        const stats = await fsp.stat(full).catch(() => undefined);
        if (stats && stats.mtimeMs < cutoff) {
          await fsp.rm(full, { recursive: true, force: true }).catch(() => undefined);
        }
      }
      if (entries.length) logger.debug('temp sweep finished', { scanned: entries.length });
    } catch (error) {
      logger.debug('temp sweep skipped', { error: (error as Error).message });
    }
  }

  activeCount(): number {
    return [...this.runtime.values()].filter((entry) => !entry.paused && !entry.cancelled).length;
  }
}

export const engine = new DownloadEngine();

export const errorText = errorMessages;
