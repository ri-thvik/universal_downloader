/** Shared contracts for platform adapters. */

export type MediaType = 'video' | 'audio' | 'image';

export interface MediaFormat {
  /** Opaque selector echoed back to /api/download (yt-dlp format id, or `direct`). */
  id: string;
  kind: MediaType;
  /** Human label such as "1080p", "320 kbps" or "Original". */
  label: string;
  container: string;
  height?: number;
  fps?: number;
  /** Average audio bitrate in kbps. */
  abr?: number;
  sizeBytes?: number;
  hasAudio?: boolean;
  /** Whether downloading this format needs FFmpeg to merge/transcode. */
  needsMerge?: boolean;
  source: 'ytdlp' | 'direct';
  note?: string;
}

export interface MediaInfo {
  sourceUrl: string;
  platform: string;
  platformLabel: string;
  mediaType: MediaType | 'collection';
  title: string;
  author?: string | null;
  thumbnail?: string | null;
  durationSeconds?: number | null;
  webpage?: string | null;
  extractor?: string | null;
  formats: MediaFormat[];
  /** Carousel / playlist members, when the platform exposes them. */
  entries?: CollectionEntry[];
  engine: 'ytdlp' | 'direct' | 'metadata-only';
  warnings: string[];
}

export interface CollectionEntry {
  id: string;
  title: string;
  url: string;
  mediaType: MediaType;
  thumbnail?: string | null;
  durationSeconds?: number | null;
  formats: MediaFormat[];
}

export interface PlatformDefinition {
  id: string;
  label: string;
  /** Domains (without www) routed to this adapter. */
  hosts: string[];
  /** Tailwind classes used for the platform chip in the UI. */
  accent: string;
  emoji: string;
  mediaTypes: MediaType[];
  /** Short, honest description of what actually works for this platform. */
  notes: string;
  /** True when the adapter needs the yt-dlp extraction engine. */
  engine: 'ytdlp' | 'direct';
}

export interface PlatformCapabilities {
  video: boolean;
  audio: boolean;
  image: boolean;
  batch: boolean;
}
