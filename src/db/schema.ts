import {
  bigint,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Persisted download tasks. This table doubles as the download queue state and
 * the download history (rows are kept after completion/cancellation).
 */
export const downloadTasks = pgTable(
  'download_tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Group id shared by all tasks submitted in one batch request. */
    batchId: uuid('batch_id'),
    sourceUrl: text('source_url').notNull(),
    platform: text('platform').notNull(),
    platformLabel: text('platform_label'),
    mediaType: text('media_type').notNull(), // video | audio | image
    title: text('title'),
    author: text('author'),
    thumbnail: text('thumbnail'),
    durationSeconds: integer('duration_seconds'),
    /** yt-dlp format selector or direct media url reference. */
    formatId: text('format_id'),
    /** Requested container/codec target, e.g. mp4, mp3, png. */
    outputFormat: text('output_format').notNull(),
    /** Human readable quality, e.g. 1080p, 320kbps, original. */
    quality: text('quality'),
    /** queued | downloading | converting | completed | failed | cancelled | paused */
    status: text('status').notNull().default('queued'),
    /** resolving | downloading | converting | finalizing | done */
    phase: text('phase'),
    progress: doublePrecision('progress').notNull().default(0),
    downloadedBytes: bigint('downloaded_bytes', { mode: 'number' }).notNull().default(0),
    totalBytes: bigint('total_bytes', { mode: 'number' }),
    speedBps: doublePrecision('speed_bps'),
    etaSeconds: integer('eta_seconds'),
    errorMessage: text('error_message'),
    errorCode: text('error_code'),
    /** Sanitized, public-safe file name inside the downloads directory. */
    fileName: text('file_name'),
    attempt: integer('attempt').notNull().default(1),
    /** Adapter specific metadata (available formats, extractor, etc.). */
    meta: jsonb('meta'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('download_tasks_status_idx').on(table.status),
    index('download_tasks_created_idx').on(table.createdAt),
    index('download_tasks_batch_idx').on(table.batchId),
  ],
);

/**
 * Single-row application settings store (id = 'global').
 */
export const appSettings = pgTable('app_settings', {
  id: text('id').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export type DownloadTaskRow = typeof downloadTasks.$inferSelect;
export type NewDownloadTask = typeof downloadTasks.$inferInsert;
