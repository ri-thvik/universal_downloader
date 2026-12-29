import { AppError } from '@/lib/core/errors';
import { logger } from '@/lib/core/logger';
import { limits } from '@/lib/core/config';
import { assertPublicDns } from '@/lib/core/security';

/**
 * Very small helper for authorised metadata lookups (oEmbed endpoints that the
 * platforms publish publicly, plus the direct-media probe used by the direct
 * adapter).
 *
 * Every request is size-capped, time-boxed, follows redirects only after
 * validating each hop against the SSRF guard, and never sends credentials.
 */

interface FetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  accept?: string;
  method?: 'GET' | 'HEAD';
  headers?: Record<string, string>;
}

interface ResponseInfo {
  finalUrl: string;
  status: number;
  contentType: string | null;
  contentLength: number | null;
  acceptRanges: boolean;
  body: string | null;
  fileNameHint?: string;
}

const SAFE_REDIRECTS = 5;

async function rawFetch(target: string, info: ResponseInfo, options: FetchOptions, depth: number): Promise<ResponseInfo> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? limits.metadataTimeoutMs);
  try {
    const response = await fetch(target, {
      method: options.method ?? 'GET',
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        // A standard browser user agent maximises compatibility with hosts that
        // reject non-browser clients (some CDNs answer 400/403 to bots).
        'user-agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
        'accept-language': 'en-US,en;q=0.9',
        accept: options.accept ?? '*/*',
        ...(info.body || options.method !== 'GET' ? {} : {}),
        ...(options.headers ?? {}),
      },
    });
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      if (depth >= SAFE_REDIRECTS) throw new AppError('NETWORK_ERROR', 'too many redirects');
      const next = new URL(location, target);
      if (!['http:', 'https:'].includes(next.protocol)) throw new AppError('BLOCKED_HOST');
      await assertPublicDns(next.hostname);
      return rawFetch(next.toString(), info, options, depth + 1);
    }
    info.finalUrl = target;
    info.status = response.status;
    info.contentType = response.headers.get('content-type');
    const lengthHeader = response.headers.get('content-length');
    info.contentLength = lengthHeader && Number.isFinite(Number(lengthHeader)) ? Number(lengthHeader) : null;
    info.acceptRanges = (response.headers.get('accept-ranges') ?? '').includes('bytes');
    const disposition = response.headers.get('content-disposition');
    const match = disposition?.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
    if (match) {
      try {
        info.fileNameHint = decodeURIComponent(match[1].replace(/"/g, ''));
      } catch {
        info.fileNameHint = match[1].replace(/"/g, '');
      }
    }
    if (options.method !== 'HEAD' && response.body && info.body === null) {
      const cap = options.maxBytes ?? limits.maxMetadataMb * 1024 * 1024;
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let received = 0;
      let text = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > cap) {
          await reader.cancel();
          throw new AppError('SIZE_LIMIT', 'metadata payload exceeded the configured cap');
        }
        text += decoder.decode(value, { stream: true });
        if (text.length > cap) break;
      }
      info.body = text;
    }
    return info;
  } catch (error) {
    if (error instanceof AppError) throw error;
    if ((error as Error).name === 'AbortError') throw new AppError('TIMEOUT');
    throw new AppError('NETWORK_ERROR', (error as Error).message);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchResource(url: string, options: FetchOptions = {}): Promise<ResponseInfo> {
  const parsed = new URL(url);
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new AppError('BLOCKED_HOST');
  await assertPublicDns(parsed.hostname);
  const info: ResponseInfo = {
    finalUrl: url,
    status: 0,
    contentType: null,
    contentLength: null,
    acceptRanges: false,
    body: null,
  };
  return rawFetch(url, info, options, 0);
}

export interface OEmbedResult {
  title?: string;
  author?: string;
  thumbnail?: string;
  provider?: string;
}

const OEMBED_ENDPOINTS: { hosts: string[]; build: (url: string) => string }[] = [
  { hosts: ['youtube.com', 'youtu.be', 'm.youtube.com', 'music.youtube.com'], build: (url) => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}` },
  { hosts: ['vimeo.com'], build: (url) => `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}` },
  { hosts: ['dailymotion.com', 'dai.ly'], build: (url) => `https://www.dailymotion.com/services/oembed?format=json&url=${encodeURIComponent(url)}` },
  { hosts: ['soundcloud.com', 'on.soundcloud.com'], build: (url) => `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(url)}` },
  { hosts: ['tiktok.com', 'vm.tiktok.com'], build: (url) => `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}` },
];

/**
 * Public oEmbed metadata. Used as a graceful fallback so the UI can still show
 * the real title/author when the extractor cannot offer a permitted download.
 */
export async function fetchOEmbed(url: string, hostname: string): Promise<OEmbedResult | null> {
  const host = hostname.toLowerCase().replace(/^www\./, '');
  const endpoint = OEMBED_ENDPOINTS.find((entry) => entry.hosts.includes(host));
  if (!endpoint) return null;
  try {
    const info = await fetchResource(endpoint.build(url), { accept: 'application/json' });
    if (info.status !== 200 || !info.body) return null;
    const data = JSON.parse(info.body) as Record<string, unknown>;
    return {
      title: typeof data.title === 'string' ? data.title : undefined,
      author: typeof data.author_name === 'string' ? data.author_name : undefined,
      thumbnail: typeof data.thumbnail_url === 'string' ? data.thumbnail_url : undefined,
      provider: typeof data.provider_name === 'string' ? data.provider_name : undefined,
    };
  } catch (error) {
    logger.debug('oEmbed lookup failed', { host, error: (error as Error).message });
    return null;
  }
}

export interface ProbeResult {
  url: string;
  contentType: string | null;
  sizeBytes: number | null;
  acceptRanges: boolean;
  fileName?: string;
}

/** HEAD-first probe (falls back to a 1-byte ranged GET) for direct media links. */
export async function probeRemoteMedia(url: string): Promise<ProbeResult> {
  let info: ResponseInfo;
  try {
    info = await fetchResource(url, { method: 'HEAD', timeoutMs: limits.metadataTimeoutMs });
    if (info.status >= 400 || (!info.contentType && info.contentLength === null)) {
      info = await fetchResource(url, {
        method: 'GET',
        headers: { range: 'bytes=0-0' },
        timeoutMs: limits.metadataTimeoutMs,
      });
    }
  } catch (error) {
    if (error instanceof AppError && error.code === 'SIZE_LIMIT') throw error;
    info = await fetchResource(url, { method: 'GET', headers: { range: 'bytes=0-0' }, timeoutMs: limits.metadataTimeoutMs });
  }
  if (info.status >= 400) {
    throw new AppError('MEDIA_UNAVAILABLE', `remote server replied ${info.status}`);
  }
  return {
    url: info.finalUrl,
    contentType: info.contentType,
    sizeBytes: info.contentLength,
    acceptRanges: info.acceptRanges,
    fileName: info.fileNameHint,
  };
}

export type { ResponseInfo };
