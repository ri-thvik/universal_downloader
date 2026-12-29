import { asStringArray, guardRate, jsonError, jsonOk, readJson, requireString } from '@/lib/api/http';
import { limits } from '@/lib/core/config';
import { AppError } from '@/lib/core/errors';
import { engineStatus } from '@/lib/platforms/ytdlp';
import { analyzeMetadataOnly, analyzeUrl, PLATFORMS } from '@/lib/platforms';
import { estimateTargetSize } from '@/lib/media/ffmpeg';
import { detectPlatform } from '@/lib/platforms/registry';
import { validatePublicUrl } from '@/lib/core/security';
import type { AnalyzeResponse, AnalyzeResponseMediaFormat } from '@/lib/downloads/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST /api/analyze — validate a URL, detect the platform, list real formats. */
export async function POST(request: Request) {
  try {
    guardRate(request, 'analyze', limits.analyzeRate);
    const body = await readJson<{ url?: string }>(request);
    const url = requireString(body.url, 'url');
    const info = await analyzeUrl(url);
    const status = await engineStatus();
    const duration = info.durationSeconds ?? null;

    const formats: AnalyzeResponseMediaFormat[] = info.formats.map((format) => ({
      id: format.id,
      kind: format.kind,
      label: format.label,
      container: format.container,
      height: format.height,
      fps: format.fps,
      abr: format.abr,
      sizeBytes: format.sizeBytes,
      hasAudio: format.hasAudio,
      needsMerge: format.needsMerge,
      source: format.source,
      note: format.note,
      estimatedBytes:
        format.sizeBytes ?? estimateTargetSize({ ...format }, format.container, duration),
    }));

    const payload: AnalyzeResponse = {
      sourceUrl: info.sourceUrl,
      platform: info.platform,
      platformLabel: info.platformLabel,
      mediaType: info.mediaType,
      title: info.title,
      author: info.author ?? null,
      thumbnail: info.thumbnail ?? null,
      durationSeconds: duration,
      webpage: info.webpage ?? null,
      extractor: info.extractor ?? null,
      engine: info.engine,
      warnings: asStringArray(info.warnings, 8),
      formats,
      entries: (info.entries ?? []).map((entry) => ({
        id: entry.id,
        title: entry.title,
        url: entry.url,
        mediaType: entry.mediaType,
        thumbnail: entry.thumbnail ?? null,
        durationSeconds: entry.durationSeconds ?? null,
      })),
      engineStatus: {
        available: status.available,
        version: status.version,
        ffmpeg: status.ffmpeg ?? false,
        ffmpegVersion: status.ffmpegVersion,
        detail: status.detail,
      },
    };
    return jsonOk(payload);
  } catch (error) {
    // Graceful degradation: surface real metadata with an explicit warning
    // instead of pretending a download is possible.
    const noFallbackCodes: string[] = [
      'UNSUPPORTED_SITE',
      'INVALID_URL',
      'ENGINE_UNAVAILABLE',
      'RATE_LIMITED',
      'BLOCKED_HOST',
      'UNSUPPORTED_FORMAT',
      'VALIDATION',
      'SIZE_LIMIT',
    ];
    if (error instanceof AppError && !noFallbackCodes.includes(error.code)) {
      try {
        const body = await request.clone().json().catch(() => undefined);
        const url = typeof body?.url === 'string' ? body.url : undefined;
        if (url) {
          const fallback = await analyzeMetadataOnly(url, error.message);
          const status = await engineStatus();
          const payload: AnalyzeResponse = {
            sourceUrl: fallback.sourceUrl,
            platform: fallback.platform,
            platformLabel: fallback.platformLabel,
            mediaType: fallback.mediaType,
            title: fallback.title,
            author: fallback.author ?? null,
            thumbnail: fallback.thumbnail ?? null,
            durationSeconds: null,
            webpage: fallback.webpage ?? null,
            extractor: fallback.extractor ?? null,
            engine: 'metadata-only',
            warnings: [error.message, ...fallback.warnings],
            formats: [],
            entries: [],
            engineStatus: {
              available: status.available,
              version: status.version,
              ffmpeg: status.ffmpeg ?? false,
              ffmpegVersion: status.ffmpegVersion,
              detail: status.detail,
            },
          };
          return jsonOk(payload);
        }
      } catch (fallbackError) {
        // The original failure is the more useful signal — never mask it.
        return jsonError(error);
      }
    }
    return jsonError(error);
  }
}

/** GET /api/analyze — quick platform detection for the paste indicator. */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url).searchParams.get('url');
    if (!url) return jsonOk({ platform: null, platformLabel: null, supported: false });
    const { host } = validatePublicUrl(url);
    const platform = detectPlatform(host);
    const engines = PLATFORMS.map((entry) => entry.id);
    return jsonOk({
      platform: platform.id,
      platformLabel: platform.label,
      supported: engines.includes(platform.id),
      accent: platform.accent,
      mediaTypes: platform.mediaTypes,
      notes: platform.notes,
    });
  } catch (error) {
    return jsonError(error);
  }
}
