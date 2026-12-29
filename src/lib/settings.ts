import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { appSettings } from '@/db/schema';
import { downloadsDir } from '@/lib/core/config';
import { logger } from '@/lib/core/logger';

/** Persisted application settings (single row, id = 'global'). */
export interface AppConfig {
  theme: 'dark' | 'light' | 'system';
  defaultVideoFormat: string;
  defaultAudioFormat: string;
  preferredQuality: string;
  maxConcurrentDownloads: number;
  autoClearTemp: boolean;
  notifications: boolean;
  /** 0 = unlimited. Applied to yt-dlp (--limit-rate) and direct stream reads. */
  bandwidthLimitKbps: number;
  language: string;
  /** Show toast notifications for finished downloads. */
  embedMetadata: boolean;
  /** Read-only, non-sensitive label of where finished files are stored. */
  storageLabel: string;
}

export const DEFAULT_SETTINGS: AppConfig = {
  theme: 'dark',
  defaultVideoFormat: 'mp4',
  defaultAudioFormat: 'mp3',
  preferredQuality: 'best',
  maxConcurrentDownloads: 3,
  autoClearTemp: true,
  notifications: true,
  bandwidthLimitKbps: 0,
  language: 'en',
  embedMetadata: true,
  storageLabel: 'server storage (media/downloads)',
};

const VIDEO_FORMATS = new Set(['mp4', 'webm', 'mkv', 'mov', 'original']);
const AUDIO_FORMATS = new Set(['mp3', 'm4a', 'aac', 'wav', 'flac', 'opus', 'ogg', 'original']);
const QUALITIES = new Set([
  'best',
  'original',
  '2160p',
  '1440p',
  '1080p',
  '720p',
  '480p',
  '360p',
  '320kbps',
  '256kbps',
  '192kbps',
  '128kbps',
]);
const LANGUAGES = new Set(['en', 'hi', 'es', 'fr', 'de', 'pt', 'ar']);

function clampSettings(patch: Partial<AppConfig>): Partial<AppConfig> {
  const next: Partial<AppConfig> = {};
  if (patch.theme && ['dark', 'light', 'system'].includes(patch.theme)) next.theme = patch.theme;
  if (patch.defaultVideoFormat && VIDEO_FORMATS.has(patch.defaultVideoFormat)) {
    next.defaultVideoFormat = patch.defaultVideoFormat;
  }
  if (patch.defaultAudioFormat && AUDIO_FORMATS.has(patch.defaultAudioFormat)) {
    next.defaultAudioFormat = patch.defaultAudioFormat;
  }
  if (patch.preferredQuality && QUALITIES.has(patch.preferredQuality)) {
    next.preferredQuality = patch.preferredQuality;
  }
  if (patch.maxConcurrentDownloads !== undefined) {
    const value = Number(patch.maxConcurrentDownloads);
    if (Number.isFinite(value)) next.maxConcurrentDownloads = Math.min(6, Math.max(1, Math.floor(value)));
  }
  if (patch.autoClearTemp !== undefined) next.autoClearTemp = Boolean(patch.autoClearTemp);
  if (patch.notifications !== undefined) next.notifications = Boolean(patch.notifications);
  if (patch.bandwidthLimitKbps !== undefined) {
    const value = Number(patch.bandwidthLimitKbps);
    if (Number.isFinite(value) && value >= 0) next.bandwidthLimitKbps = Math.min(10_000_000, Math.floor(value));
  }
  if (patch.language && LANGUAGES.has(patch.language)) next.language = patch.language;
  if (patch.embedMetadata !== undefined) next.embedMetadata = Boolean(patch.embedMetadata);
  return next;
}

export async function getSettings(): Promise<AppConfig> {
  try {
    const rows = await db.select().from(appSettings).where(eq(appSettings.id, 'global')).limit(1);
    const stored = (rows[0]?.value ?? {}) as Partial<AppConfig>;
    return { ...DEFAULT_SETTINGS, ...stored, storageLabel: DEFAULT_SETTINGS.storageLabel };
  } catch (error) {
    logger.warn('settings read failed, using defaults', { error: (error as Error).message });
    return { ...DEFAULT_SETTINGS, storageLabel: downloadsDir ? DEFAULT_SETTINGS.storageLabel : DEFAULT_SETTINGS.storageLabel };
  }
}

export async function updateSettings(patch: Partial<AppConfig>): Promise<AppConfig> {
  const current = await getSettings();
  const next: AppConfig = { ...current, ...clampSettings(patch), storageLabel: DEFAULT_SETTINGS.storageLabel };
  await db
    .insert(appSettings)
    .values({ id: 'global', value: next })
    .onConflictDoUpdate({ target: appSettings.id, set: { value: next, updatedAt: new Date() } });
  logger.info('settings updated', { keys: Object.keys(clampSettings(patch)) });
  return next;
}
