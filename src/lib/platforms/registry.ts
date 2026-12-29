import type { PlatformDefinition } from './types';

/**
 * Platform registry. Every supported website is declared here and routed to an
 * adapter by hostname. Adding a new site = add an entry (plus, if the site
 * needs special handling, a new adapter module) — no other code changes.
 *
 * Notes are intentionally honest: they describe what the adapter can really
 * do, including platform-side restrictions (login walls, DRM, etc.).
 */
export const PLATFORMS: PlatformDefinition[] = [
  {
    id: 'youtube',
    label: 'YouTube',
    hosts: ['youtube.com', 'youtu.be', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com'],
    accent: 'bg-red-500/15 text-red-400 border-red-500/30',
    emoji: '▶️',
    mediaTypes: ['video', 'audio'],
    notes: 'Public videos, Shorts and music tracks. Video+audio streams are merged with FFmpeg.',
    engine: 'ytdlp',
  },
  {
    id: 'instagram',
    label: 'Instagram',
    hosts: ['instagram.com', 'instagr.am', 'ddinstagram.com'],
    accent: 'bg-fuchsia-500/15 text-fuchsia-400 border-fuchsia-500/30',
    emoji: '📸',
    mediaTypes: ['video', 'image'],
    notes: 'Publicly visible posts, Reels and carousels. Private accounts and stories require authorised access and are never bypassed.',
    engine: 'ytdlp',
  },
  {
    id: 'pinterest',
    label: 'Pinterest',
    hosts: ['pinterest.com', 'pin.it', 'pinterest.co.uk', 'pinterest.ca', 'pinterest.de'],
    accent: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
    emoji: '📌',
    mediaTypes: ['image', 'video'],
    notes: 'Public pins: original resolution images and pin videos where the pin exposes them.',
    engine: 'ytdlp',
  },
  {
    id: 'twitter',
    label: 'X (Twitter)',
    hosts: ['twitter.com', 'x.com', 't.co'],
    accent: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
    emoji: '𝕏',
    mediaTypes: ['video', 'audio'],
    notes: 'Public posts with video. Protected accounts and age-gated media are not accessible.',
    engine: 'ytdlp',
  },
  {
    id: 'facebook',
    label: 'Facebook',
    hosts: ['facebook.com', 'fb.watch', 'fb.com', 'm.facebook.com'],
    accent: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
    emoji: '🌐',
    mediaTypes: ['video'],
    notes: 'Publicly shared videos and reels. Login-gated or friends-only content cannot be downloaded.',
    engine: 'ytdlp',
  },
  {
    id: 'reddit',
    label: 'Reddit',
    hosts: ['reddit.com', 'redd.it', 'v.redd.it', 'old.reddit.com', 'np.reddit.com'],
    accent: 'bg-orange-500/15 text-orange-400 border-orange-500/30',
    emoji: '👽',
    mediaTypes: ['video', 'image'],
    notes: 'Public posts. Hosted Reddit video is downloaded as video; DASH audio is merged when available. Cross-host media (i.redd.it, imgur) is handled by the direct adapter.',
    engine: 'ytdlp',
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    hosts: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'],
    accent: 'bg-teal-500/15 text-teal-400 border-teal-500/30',
    emoji: '🎵',
    mediaTypes: ['video'],
    notes: 'Publicly available videos, including watermarked and watermark-free variants when exposed.',
    engine: 'ytdlp',
  },
  {
    id: 'vimeo',
    label: 'Vimeo',
    hosts: ['vimeo.com', 'player.vimeo.com'],
    accent: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
    emoji: '🎬',
    mediaTypes: ['video', 'audio'],
    notes: 'Public and unlisted videos that do not require a password. DRM protected rentals are rejected.',
    engine: 'ytdlp',
  },
  {
    id: 'dailymotion',
    label: 'Dailymotion',
    hosts: ['dailymotion.com', 'dai.ly'],
    accent: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
    emoji: '📺',
    mediaTypes: ['video'],
    notes: 'Public videos and playlists (first items only, to keep responses fast).',
    engine: 'ytdlp',
  },
  {
    id: 'twitch',
    label: 'Twitch',
    hosts: ['twitch.tv', 'clips.twitch.tv'],
    accent: 'bg-violet-500/15 text-violet-400 border-violet-500/30',
    emoji: '🟣',
    mediaTypes: ['video'],
    notes: 'VODs, highlights and clips that the broadcaster permits downloading. Sub-only VODs require authorised cookies and are not accessed.',
    engine: 'ytdlp',
  },
  {
    id: 'soundcloud',
    label: 'SoundCloud',
    hosts: ['soundcloud.com', 'on.soundcloud.com', 'snd.sc'],
    accent: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
    emoji: '🎧',
    mediaTypes: ['audio'],
    notes: 'Tracks where the uploader enables public streaming/download. Progressive and HLS variants are transcoded with FFmpeg.',
    engine: 'ytdlp',
  },
  {
    id: 'imgur',
    label: 'Imgur',
    hosts: ['imgur.com', 'i.imgur.com'],
    accent: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    emoji: '🖼️',
    mediaTypes: ['image', 'video'],
    notes: 'Public images, GIFV and mp4 conversions.',
    engine: 'ytdlp',
  },
  {
    id: 'bilibili',
    label: 'Bilibili',
    hosts: ['bilibili.com', 'b23.tv'],
    accent: 'bg-pink-500/15 text-pink-400 border-pink-500/30',
    emoji: '📺',
    mediaTypes: ['video'],
    notes: 'Public videos without area restrictions.',
    engine: 'ytdlp',
  },
  {
    id: 'streamable',
    label: 'Streamable',
    hosts: ['streamable.com'],
    accent: 'bg-lime-500/15 text-lime-400 border-lime-500/30',
    emoji: '🎞️',
    mediaTypes: ['video'],
    notes: 'Public embedded videos.',
    engine: 'ytdlp',
  },
  {
    id: 'loom',
    label: 'Loom',
    hosts: ['loom.com'],
    accent: 'bg-purple-500/15 text-purple-400 border-purple-500/30',
    emoji: '🎥',
    mediaTypes: ['video'],
    notes: 'Publicly shared recordings (private workspace videos are not accessible).',
    engine: 'ytdlp',
  },
  {
    id: 'archive',
    label: 'Archive.org',
    hosts: ['archive.org'],
    accent: 'bg-stone-500/15 text-stone-300 border-stone-500/30',
    emoji: '🏛️',
    mediaTypes: ['video', 'audio', 'image'],
    notes: 'Public domain media collections from the Internet Archive.',
    engine: 'ytdlp',
  },
  {
    id: 'bandcamp',
    label: 'Bandcamp',
    hosts: ['bandcamp.com'],
    accent: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    emoji: '🎼',
    mediaTypes: ['audio'],
    notes: 'Public track pages and free/streamable albums.',
    engine: 'ytdlp',
  },
  {
    id: 'mastodon',
    label: 'Mastodon',
    hosts: ['mastodon.social'],
    accent: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
    emoji: '🐘',
    mediaTypes: ['video', 'image'],
    notes: 'Public posts with attachments.',
    engine: 'ytdlp',
  },
  {
    id: 'bluesky',
    label: 'Bluesky',
    hosts: ['bsky.app'],
    accent: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
    emoji: '🦋',
    mediaTypes: ['video', 'image'],
    notes: 'Public posts with attachments.',
    engine: 'ytdlp',
  },
  {
    id: 'direct',
    label: 'Direct media link',
    hosts: [],
    accent: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
    emoji: '🔗',
    mediaTypes: ['video', 'audio', 'image'],
    notes: 'Any publicly reachable direct file URL (.mp4/.mp3/.jpg/…) served over http(s) with strict SSRF protection.',
    engine: 'direct',
  },
];

export const PLATFORM_MAP = new Map(PLATFORMS.map((platform) => [platform.id, platform]));

export function platformLabel(id: string): string {
  return PLATFORM_MAP.get(id)?.label ?? 'Unknown source';
}

/** Resolves a hostname to a platform definition, falling back to `direct`. */
export function detectPlatform(hostname: string): PlatformDefinition {
  const host = hostname.toLowerCase().replace(/^www\./, '');
  for (const platform of PLATFORMS) {
    for (const candidate of platform.hosts) {
      if (host === candidate || host.endsWith(`.${candidate}`)) return platform;
    }
  }
  return PLATFORM_MAP.get('direct') as PlatformDefinition;
}

export function getPlatform(id: string): PlatformDefinition | undefined {
  return PLATFORM_MAP.get(id);
}
