import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import { AppError } from './errors';

/**
 * URL + SSRF hardening helpers.
 *
 * Outbound requests are restricted to http(s) on publicly routable hosts.
 * Private, loopback, link-local and unique-local ranges are rejected so a
 * crafted URL can never be used to probe the server or internal network.
 */

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

const PRIVATE_V4_BLOCKS = [
  { start: '0.0.0.0', end: '0.255.255.255' },
  { start: '10.0.0.0', end: '10.255.255.255' },
  { start: '100.64.0.0', end: '100.127.255.255' },
  { start: '127.0.0.0', end: '127.255.255.255' },
  { start: '169.254.0.0', end: '169.254.255.255' },
  { start: '172.16.0.0', end: '172.31.255.255' },
  { start: '192.0.0.0', end: '192.0.0.255' },
  { start: '192.168.0.0', end: '192.168.255.255' },
  { start: '198.18.0.0', end: '198.19.255.255' },
  { start: '224.0.0.0', end: '255.255.255.255' },
];

function ipv4ToLong(ip: string): number {
  return ip.split('.').reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const value = ipv4ToLong(ip);
    return PRIVATE_V4_BLOCKS.some(
      (block) => value >= ipv4ToLong(block.start) && value <= ipv4ToLong(block.end),
    );
  }
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::' || lower === 'fc00::' || lower === 'fe80::') return true;
  // IPv6: block link-local (fe80::/10), unique local (fc00::/7) and multicast.
  return /^(fe[89ab]|f[cd]|ff)/i.test(lower);
}

/** Hostnames that the UI advertises as supported platforms. */
export const SUPPORTED_HOSTNAMES: string[] = [
  'youtube.com',
  'youtu.be',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'instagram.com',
  'instagr.am',
  'ddinstagram.com',
  'pinterest.com',
  'pin.it',
  'pinterest.co.uk',
  'pinterest.ca',
  'twitter.com',
  'x.com',
  't.co',
  'facebook.com',
  'fb.watch',
  'fb.com',
  'm.facebook.com',
  'reddit.com',
  'redd.it',
  'v.redd.it',
  'old.reddit.com',
  'np.reddit.com',
  'tiktok.com',
  'vm.tiktok.com',
  'vt.tiktok.com',
  'vimeo.com',
  'player.vimeo.com',
  'dailymotion.com',
  'dai.ly',
  'twitch.tv',
  'clips.twitch.tv',
  'soundcloud.com',
  'on.soundcloud.com',
  'snd.sc',
  'imgur.com',
  'i.imgur.com',
  'medium.com',
  'flickr.com',
  'mastodon.social',
  'bsky.app',
  'loom.com',
  'streamable.com',
  'bilibili.com',
  'b23.tv',
  'ok.ru',
  'bandcamp.com',
  'archive.org',
];

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '');
}

export function isSupportedHost(hostname: string): boolean {
  const host = normalizeHost(hostname);
  if (SUPPORTED_HOSTNAMES.includes(host)) return true;
  // allow brand second-level domains, e.g. pinterest.de, twitch.tv subdomains
  return SUPPORTED_HOSTNAMES.some((candidate) => {
    const base = normalizeHost(candidate);
    return host.endsWith(`.${base}`);
  });
}

export interface UrlCheckResult {
  url: URL;
  host: string;
  platformHint: string | null;
}

/**
 * Validates a user supplied URL: protocol allowlist, hostname sanity, no
 * credentials in the URL, no non-public IP targets.
 */
export function validatePublicUrl(input: string, options?: { requireSupportedHost?: boolean }): UrlCheckResult {
  const trimmed = (input ?? '').trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new AppError('INVALID_URL');
  }
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withProtocol);
  } catch {
    throw new AppError('INVALID_URL');
  }
  if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
    throw new AppError('INVALID_URL', `protocol ${url.protocol} is not allowed`);
  }
  if (url.username || url.password) {
    throw new AppError('INVALID_URL', 'credentials in URL are not allowed');
  }
  if (!url.hostname || url.hostname.includes(' ') || url.hostname.length > 253) {
    throw new AppError('INVALID_URL');
  }
  const host = normalizeHost(url.hostname);
  if (!/^[a-z0-9.-]+$/.test(host) || !host.includes('.')) {
    throw new AppError('INVALID_URL', `hostname "${host}" is not a public domain`);
  }
  if (net.isIP(url.hostname) && isPrivateAddress(url.hostname)) {
    throw new AppError('BLOCKED_HOST');
  }
  if (!net.isIP(url.hostname) && (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local'))) {
    throw new AppError('BLOCKED_HOST');
  }
  if (options?.requireSupportedHost && !isSupportedHost(host)) {
    throw new AppError('UNSUPPORTED_SITE');
  }
  return { url, host, platformHint: null };
}

/**
 * Resolves a hostname and refuses targets that map to private/reserved space.
 * Called before any outbound metadata request or direct media download.
 */
export async function assertPublicDns(hostname: string): Promise<void> {
  if (net.isIP(hostname)) {
    if (isPrivateAddress(hostname)) throw new AppError('BLOCKED_HOST');
    return;
  }
  let records: string[];
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true }).then((rows) => rows.map((row) => row.address));
  } catch {
    throw new AppError('NETWORK_ERROR', `DNS resolution failed for ${hostname}`);
  }
  if (!records.length) throw new AppError('NETWORK_ERROR', 'DNS returned no addresses');
  if (records.some((address) => isPrivateAddress(address))) {
    throw new AppError('BLOCKED_HOST', 'host resolves to a private address');
  }
}

/**
 * Removes path traversal sequences and filesystem-hostile characters while
 * keeping the title readable. Length is capped for long platform titles.
 */
export function sanitizeFilename(input: string, fallback = 'download'): string {
  const base = (input ?? '')
    .normalize('NFKD')
    // Strip control characters, filesystem metacharacters and path separators.
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/[\u2028\u2029]/g, ' ')
    // Remove dot-only segments so "../../etc/passwd" can never survive.
    .replace(/(^|\s)\.{1,2}(\s|$)/g, ' ')
    .replace(/(^|\s)\.{2,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 140)
    .trim();
  if (!base) return fallback;
  // Guard against reserved Windows device names.
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base)) return `${fallback}_1`;
  return base;
}

/** Ensures a resolved file name stays inside the target directory. */
export function safeJoin(dir: string, fileName: string): string {
  const resolved = path.resolve(dir, fileName);
  const normalizedDir = path.resolve(dir);
  if (resolved !== normalizedDir && !resolved.startsWith(normalizedDir + path.sep)) {
    throw new AppError('INTERNAL', 'resolved path escaped the storage directory');
  }
  return resolved;
}

export function extensionFor(container: string): string {
  const known = new Set([
    'mp4', 'webm', 'mkv', 'mov', 'avi', 'flv', 'm4v', '3gp', 'ts',
    'mp3', 'm4a', 'aac', 'wav', 'flac', 'opus', 'ogg', 'oga', 'weba',
    'jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp',
  ]);
  const ext = container.toLowerCase().replace(/^\./, '');
  return known.has(ext) ? ext : 'bin';
}

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-matroska': 'mkv',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/flac': 'flac',
  'audio/ogg': 'ogg',
  'audio/opus': 'opus',
};

export function extFromMime(mime: string | null | undefined): string | undefined {
  if (!mime) return undefined;
  const clean = mime.split(';')[0].trim().toLowerCase();
  return MIME_EXT[clean];
}

export function isMediaMime(mime: string | null | undefined): boolean {
  if (!mime) return true;
  const clean = mime.split(';')[0].trim().toLowerCase();
  return /^(image|video|audio)\//.test(clean) || clean === 'application/octet-stream' || clean === 'binary/octet-stream';
}

/** True when the string is a plausible direct media link (used by the direct adapter). */
export function looksLikeDirectMedia(url: URL): boolean {
  const pathname = url.pathname.toLowerCase();
  return /\.(mp4|m4v|mov|webm|mkv|mp3|m4a|aac|wav|flac|ogg|opus|jpg|jpeg|png|webp|gif|avif|bmp)$/.test(pathname);
}
