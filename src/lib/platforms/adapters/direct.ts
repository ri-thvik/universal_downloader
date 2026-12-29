import { AppError } from '@/lib/core/errors';
import { extensionFor, isMediaMime, validatePublicUrl } from '@/lib/core/security';
import { platformLabel } from '@/lib/platforms/registry';
import { probeRemoteMedia } from '@/lib/platforms/http';
import type { MediaFormat, MediaInfo, MediaType } from '@/lib/platforms/types';

const IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp']);
const AUDIO_EXT = new Set(['mp3', 'm4a', 'aac', 'wav', 'flac', 'opus', 'ogg', 'oga', 'weba']);
const VIDEO_EXT = new Set(['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'flv', '3gp', 'ts']);

function kindFrom(ext: string, mime: string | null): MediaType {
  if (mime?.startsWith('image/')) return 'image';
  if (mime?.startsWith('audio/')) return 'audio';
  if (mime?.startsWith('video/')) return 'video';
  if (IMAGE_EXT.has(ext)) return 'image';
  if (AUDIO_EXT.has(ext)) return 'audio';
  return 'video';
}

/**
 * Adapter for plain http(s) media files. This is the adapter that always works:
 * any publicly reachable direct link is streamed to disk with real progress,
 * server-side size caps and strict SSRF validation.
 */
export async function analyzeDirect(input: string): Promise<MediaInfo> {
  const { url } = validatePublicUrl(input);
  const probe = await probeRemoteMedia(url.toString());
  if (!isMediaMime(probe.contentType)) {
    throw new AppError('UNSUPPORTED_FORMAT', `content-type ${probe.contentType ?? 'unknown'} is not media`);
  }
  const pathname = decodeURIComponent(probe.url.split('?')[0]);
  const guessedExt = pathname.includes('.') ? pathname.split('.').pop()!.toLowerCase() : '';
  const ext = extensionFor(guessedExt || (probe.contentType?.split('/')[1] ?? 'bin'));
  const kind = kindFrom(ext, probe.contentType);
  const name = probe.fileName?.replace(/\.[a-z0-9]+$/i, '') ?? pathname.split('/').pop()?.replace(/\.[a-z0-9]+$/i, '') ?? 'Direct media';

  const format: MediaFormat = {
    id: 'direct',
    kind,
    label: 'Original',
    container: ext,
    sizeBytes: probe.sizeBytes ?? undefined,
    hasAudio: kind !== 'image',
    source: 'direct',
    note: probe.contentType ?? undefined,
  };

  return {
    sourceUrl: url.toString(),
    platform: 'direct',
    platformLabel: platformLabel('direct'),
    mediaType: kind,
    title: name || 'Direct media',
    author: probe.url ? new URL(probe.url).hostname : null,
    thumbnail: kind === 'image' ? probe.url : null,
    durationSeconds: null,
    webpage: url.toString(),
    extractor: 'direct',
    formats: [format],
    engine: 'direct',
    warnings: probe.acceptRanges ? [] : ['This server does not support range requests, so paused downloads restart from the beginning.'],
  };
}
