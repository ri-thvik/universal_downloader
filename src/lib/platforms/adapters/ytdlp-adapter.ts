import { AppError } from '@/lib/core/errors';
import { ffmpegAvailable } from '@/lib/platforms/ytdlp';
import { platformLabel } from '@/lib/platforms/registry';
import type { MediaFormat, MediaInfo, MediaType } from '@/lib/platforms/types';

/** Raw yt-dlp format object (only the fields we consume). */
interface RawFormat {
  format_id?: string;
  format_note?: string;
  ext?: string;
  protocol?: string;
  vcodec?: string | null;
  acodec?: string | null;
  height?: number | null;
  width?: number | null;
  fps?: number | null;
  abr?: number | null;
  tbr?: number | null;
  filesize?: number | null;
  filesize_approx?: number | null;
  url?: string;
  resolution?: string | null;
  has_drm?: boolean;
  language?: string | null;
}

interface RawInfo {
  _type?: string;
  id?: string;
  title?: string;
  fulltitle?: string;
  description?: string;
  uploader?: string;
  uploader_id?: string;
  channel?: string;
  playlist_title?: string;
  webpage_url?: string;
  original_url?: string;
  thumbnail?: string;
  duration?: number | null;
  extractor?: string;
  extractor_key?: string;
  entries?: RawInfo[];
  formats?: RawFormat[];
  url?: string;
  ext?: string;
  live_status?: string;
  is_live?: boolean;
  has_drm?: boolean;
  resolution?: string | null;
}

const IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp']);
const CONTAINER_PRIORITY = ['mp4', 'webm', 'mkv', 'm4a', 'mp3', 'opus', 'ogg', 'jpg', 'png'];

function isImage(ext?: string): boolean {
  return !!ext && IMAGE_EXT.has(ext.toLowerCase());
}

function safeSize(format: RawFormat): number | undefined {
  return format.filesize ?? format.filesize_approx ?? undefined;
}

function bestThumbnail(info: RawInfo): string | undefined {
  if (info.thumbnail) return info.thumbnail;
  return undefined;
}

function dedupe(formats: MediaFormat[]): MediaFormat[] {
  const seen = new Map<string, MediaFormat>();
  for (const format of formats) {
    const key = `${format.kind}:${format.container}:${format.height ?? format.abr ?? format.label}:${format.hasAudio ? 'a' : 'v'}`;
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, format);
      continue;
    }
    const existingSize = existing.sizeBytes ?? 0;
    const candidateSize = format.sizeBytes ?? 0;
    if (candidateSize > existingSize || (candidateSize === existingSize && (format.note ?? '') < (existing.note ?? ''))) {
      seen.set(key, format);
    }
  }
  return [...seen.values()];
}

function sortFormats(formats: MediaFormat[]): MediaFormat[] {
  const order = (container: string) => {
    const index = CONTAINER_PRIORITY.indexOf(container);
    return index === -1 ? 99 : index;
  };
  return [...formats].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'video' ? -1 : 1;
    if (a.kind === 'video') return (b.height ?? 0) - (a.height ?? 0) || order(a.container) - order(b.container);
    if (a.kind === 'audio') return (b.abr ?? 0) - (a.abr ?? 0) || order(a.container) - order(b.container);
    return order(a.container) - order(b.container);
  });
}

/**
 * Maps a yt-dlp metadata document into our MediaInfo contract.
 *
 * Only formats that genuinely exist are surfaced, and video-only DASH variants
 * are only advertised when FFmpeg is present so we can merge the audio track.
 */
export function mapYtDlpInfo(sourceUrl: string, platform: string, raw: RawInfo): MediaInfo {
  const ffmpeg = ffmpegAvailable();
  const warnings: string[] = [];

  if (raw._type === 'playlist' && Array.isArray(raw.entries)) {
    const entries = raw.entries
      .filter((entry) => entry && (entry.webpage_url || entry.original_url || entry.id))
      .slice(0, 12)
      .map((entry, index) => ({
        id: String(entry.id ?? index),
        title: entry.title ?? entry.fulltitle ?? `Item ${index + 1}`,
        url: (entry.webpage_url ?? entry.original_url ?? '') as string,
        mediaType: 'video' as MediaType,
        thumbnail: bestThumbnail(entry) ?? null,
        durationSeconds: entry.duration ?? null,
        formats: [],
      }));
    return {
      sourceUrl: (raw.webpage_url ?? sourceUrl) as string,
      platform,
      platformLabel: platformLabel(platform),
      mediaType: 'collection',
      title: raw.title ?? raw.playlist_title ?? 'Collection',
      author: (raw.uploader ?? raw.channel ?? null) as string | null,
      thumbnail: bestThumbnail(raw) ?? entries[0]?.thumbnail ?? null,
      durationSeconds: null,
      webpage: (raw.webpage_url ?? sourceUrl) as string,
      extractor: (raw.extractor_key ?? raw.extractor ?? null) as string | null,
      formats: [],
      entries,
      engine: 'ytdlp',
      warnings: [
        `This link points to a collection with ${raw.entries.length} item(s). The first ${entries.length} are listed for individual analysis.`,
      ],
    };
  }

  const rawFormats = (raw.formats ?? []).filter((format) => {
    if (format.has_drm) return false;
    if (!format.ext) return false;
    if (format.ext.toLowerCase() === 'mhtml') return false; // storyboards / thumbnails
    if (format.protocol?.includes('websocket')) return false;
    return Boolean(format.url);
  });

  const formats: MediaFormat[] = [];
  for (const format of rawFormats) {
    const ext = (format.ext ?? 'bin').toLowerCase();
    const size = safeSize(format);
    const hasAudio = Boolean(format.acodec && format.acodec !== 'none');
    const hasVideo = Boolean(format.vcodec && format.vcodec !== 'none');

    if (isImage(ext)) {
      formats.push({
        id: String(format.format_id ?? ext),
        kind: 'image',
        label: 'Original',
        container: ext,
        sizeBytes: size,
        source: 'ytdlp',
        note: format.format_note ?? undefined,
      });
      continue;
    }

    if (hasVideo) {
      const height = format.height ?? undefined;
      const fps = format.fps && format.fps > 30 ? Math.round(format.fps) : undefined;
      if (!height && !format.width) continue; // video-only unknown resolution is useless for the UI
      if (!hasAudio && !ffmpeg) continue; // cannot merge DASH audio without ffmpeg
      formats.push({
        id: hasAudio ? String(format.format_id) : `${format.format_id}+bestaudio/${format.format_id}`,
        kind: 'video',
        label: `${height ?? format.width}p${fps ? fps : ''}`,
        container: ext,
        height,
        fps,
        sizeBytes: size,
        hasAudio,
        needsMerge: !hasAudio,
        source: 'ytdlp',
        note: format.format_note ?? undefined,
      });
      continue;
    }

    if (hasAudio) {
      const abr = format.abr ?? (format.tbr ? Math.round(format.tbr) : undefined);
      formats.push({
        id: String(format.format_id),
        kind: 'audio',
        label: abr ? `${Math.round(abr)} kbps` : 'Original',
        container: ext,
        abr,
        sizeBytes: size,
        hasAudio: true,
        source: 'ytdlp',
        note: format.format_note ?? undefined,
      });
    }
  }

  // Single-file entries (images, simple mp4 pages) that expose no format list.
  if (!formats.length && raw.url && raw.ext) {
    const ext = raw.ext.toLowerCase();
    formats.push({
      id: 'direct',
      kind: isImage(ext) ? 'image' : 'video',
      label: 'Original',
      container: ext,
      sizeBytes: undefined,
      source: 'ytdlp',
    });
  }

  const deduped = sortFormats(dedupe(formats));
  if (!deduped.length) {
    throw new AppError('PERMISSION_UNAVAILABLE', 'no downloadable format exposed by the platform', 422);
  }
  if (raw.is_live || raw.live_status === 'is_live') {
    warnings.push('This is a live stream; only the already-broadcast portion can be captured.');
  }
  if (deduped.some((format) => format.needsMerge)) {
    warnings.push('High quality variants are provided as separate video and audio streams and are merged with FFmpeg.');
  }

  const kinds = new Set(deduped.map((format) => format.kind));
  const mediaType: MediaType = kinds.has('video') ? 'video' : kinds.has('audio') ? 'audio' : 'image';

  return {
    sourceUrl: (raw.webpage_url ?? raw.original_url ?? sourceUrl) as string,
    platform,
    platformLabel: platformLabel(platform),
    mediaType,
    title: raw.title ?? raw.fulltitle ?? 'Untitled media',
    author: (raw.uploader ?? raw.channel ?? raw.uploader_id ?? null) as string | null,
    thumbnail: bestThumbnail(raw) ?? null,
    durationSeconds: raw.duration ?? null,
    webpage: (raw.webpage_url ?? sourceUrl) as string,
    extractor: (raw.extractor_key ?? raw.extractor ?? null) as string | null,
    formats: deduped,
    engine: 'ytdlp',
    warnings,
  };
}

export type { RawInfo };
