import { AppError } from '@/lib/core/errors';
import { logger } from '@/lib/core/logger';
import { validatePublicUrl } from '@/lib/core/security';
import { detectPlatform } from '@/lib/platforms/registry';
import { analyzeDirect } from '@/lib/platforms/adapters/direct';
import { mapYtDlpInfo, type RawInfo } from '@/lib/platforms/adapters/ytdlp-adapter';
import { engineStatus, extractMetadata } from '@/lib/platforms/ytdlp';
import { fetchOEmbed } from '@/lib/platforms/http';
import type { MediaInfo } from '@/lib/platforms/types';

export { PLATFORMS, PLATFORM_MAP, detectPlatform, getPlatform, platformLabel } from '@/lib/platforms/registry';
export type { MediaFormat, MediaInfo, MediaType } from '@/lib/platforms/types';

/**
 * Entry point for URL analysis: validate → detect platform → run the matching
 * adapter → return real, available formats only.
 */
export async function analyzeUrl(input: string): Promise<MediaInfo> {
  const { url, host } = validatePublicUrl(input);
  const platform = detectPlatform(host);
  logger.info('analysis started', { host, platform: platform.id });

  if (platform.engine === 'direct') {
    try {
      const info = await analyzeDirect(url.toString());
      info.platform = platform.id === 'direct' ? 'direct' : platform.id;
      return info;
    } catch (error) {
      if (error instanceof AppError && error.code === 'UNSUPPORTED_FORMAT') {
        throw new AppError('UNSUPPORTED_SITE', 'the address did not return a media file', 422);
      }
      throw error;
    }
  }

  const status = await engineStatus();
  if (!status.available) {
    throw new AppError('ENGINE_UNAVAILABLE', status.detail ?? 'extraction engine unavailable', 503);
  }

  const { json } = await extractMetadata(url.toString());
  const info = mapYtDlpInfo(url.toString(), platform.id, json as RawInfo);
  if (info.extractor && /generic/i.test(info.extractor)) {
    info.warnings.push(
      'This page was handled by the generic extractor; only media that the page publicly exposes is downloadable.',
    );
  }
  return info;
}

/**
 * When the extractor cannot offer a permitted download we still show the real
 * title/author from the platform's public oEmbed API, with an explicit warning
 * instead of pretending the download works.
 */
export async function analyzeMetadataOnly(input: string, reason: string): Promise<MediaInfo> {
  const { url, host } = validatePublicUrl(input);
  const platform = detectPlatform(host);
  const oembed = await fetchOEmbed(url.toString(), host);
  return {
    sourceUrl: url.toString(),
    platform: platform.id,
    platformLabel: platform.label,
    mediaType: platform.mediaTypes[0] ?? 'video',
    title: oembed?.title ?? 'Media from ' + platform.label,
    author: oembed?.author ?? null,
    thumbnail: oembed?.thumbnail ?? null,
    durationSeconds: null,
    webpage: url.toString(),
    extractor: 'oembed-fallback',
    formats: [],
    engine: 'metadata-only',
    warnings: [reason],
  };
}
