import { and, asc, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import { db } from '@/db';
import { downloadTasks, type DownloadTaskRow, type NewDownloadTask } from '@/db/schema';
import { limits } from '@/lib/core/config';
import { logger } from '@/lib/core/logger';
import type { PublicTask, TaskStatus } from './types';

/** Persistence layer for download tasks (queue state + history). */

export async function createTask(values: NewDownloadTask): Promise<DownloadTaskRow> {
  const rows = await db.insert(downloadTasks).values(values).returning();
  return rows[0];
}

export async function getTaskRow(id: string): Promise<DownloadTaskRow | undefined> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  const rows = await db.select().from(downloadTasks).where(eq(downloadTasks.id, id)).limit(1);
  return rows[0];
}

export async function patchTask(id: string, patch: Partial<NewDownloadTask>): Promise<DownloadTaskRow | undefined> {
  const rows = await db
    .update(downloadTasks)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(downloadTasks.id, id))
    .returning();
  return rows[0];
}

export interface ListOptions {
  status?: TaskStatus[];
  batchId?: string;
  limit?: number;
  offset?: number;
  search?: string;
}

export async function listTasks(options: ListOptions = {}): Promise<DownloadTaskRow[]> {
  const filters = [];
  if (options.status?.length) filters.push(inArray(downloadTasks.status, options.status));
  if (options.batchId) filters.push(eq(downloadTasks.batchId, options.batchId));
  if (options.search) {
    filters.push(sql`(${downloadTasks.title} ilike ${'%' + options.search + '%'} or ${downloadTasks.sourceUrl} ilike ${'%' + options.search + '%'})`);
  }
  return db
    .select()
    .from(downloadTasks)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(downloadTasks.createdAt))
    .limit(Math.min(options.limit ?? 100, 300))
    .offset(options.offset ?? 0);
}

export async function takeNextQueued(): Promise<DownloadTaskRow | undefined> {
  const rows = await db
    .select()
    .from(downloadTasks)
    .where(eq(downloadTasks.status, 'queued'))
    .orderBy(asc(downloadTasks.createdAt))
    .limit(1);
  return rows[0];
}

export async function clearHistory(): Promise<number> {
  const result = await db.delete(downloadTasks).where(
    inArray(downloadTasks.status, ['completed', 'failed', 'cancelled']),
  ).returning({ id: downloadTasks.id });
  logger.info('history cleared', { removed: result.length });
  return result.length;
}

export async function deleteTaskRow(id: string): Promise<boolean> {
  const result = await db.delete(downloadTasks).where(eq(downloadTasks.id, id)).returning({ id: downloadTasks.id });
  return result.length > 0;
}

/** Keeps the history table bounded (oldest finished rows are pruned). */
export async function pruneHistory(): Promise<void> {
  try {
    await db.execute(sql`
      delete from download_tasks
      where id in (
        select id from download_tasks
        where status in ('completed','failed','cancelled')
        order by created_at desc
        offset ${limits.historyLimit}
      )
    `);
  } catch (error) {
    logger.debug('history prune skipped', { error: (error as Error).message });
  }
}

/** Marks tasks left in-flight by a server restart so the user can retry them. */
export async function recoverInterrupted(): Promise<number> {
  const rows = await db
    .update(downloadTasks)
    .set({
      status: 'failed',
      phase: null,
      errorCode: 'TIMEOUT',
      errorMessage: 'Download was interrupted by a server restart. Press retry to continue where possible.',
      updatedAt: new Date(),
    })
    .where(inArray(downloadTasks.status, ['downloading', 'converting']))
    .returning({ id: downloadTasks.id });
  if (rows.length) logger.warn('recovered interrupted downloads', { count: rows.length });
  return rows.length;
}

export async function purgeOldTempMarkers(): Promise<void> {
  await db.delete(downloadTasks).where(
    and(inArray(downloadTasks.status, ['cancelled']), lt(downloadTasks.updatedAt, new Date(Date.now() - 7 * 24 * 3600 * 1000))),
  );
}

const ACTIVE: TaskStatus[] = ['queued', 'downloading', 'converting'];

export function isActiveStatus(status: string): boolean {
  return ACTIVE.includes(status as TaskStatus);
}

/** Strips anything the browser has no business knowing (paths, temp names). */
export function toPublicTask(row: DownloadTaskRow): PublicTask {
  return {
    id: row.id,
    batchId: row.batchId ?? null,
    sourceUrl: row.sourceUrl,
    platform: row.platform,
    platformLabel: row.platformLabel,
    mediaType: row.mediaType,
    title: row.title,
    author: row.author,
    thumbnail: row.thumbnail,
    durationSeconds: row.durationSeconds,
    formatId: row.formatId,
    outputFormat: row.outputFormat,
    quality: row.quality,
    status: row.status as TaskStatus,
    phase: row.phase,
    progress: row.progress,
    downloadedBytes: row.downloadedBytes,
    totalBytes: row.totalBytes,
    speedBps: row.speedBps,
    etaSeconds: row.etaSeconds,
    errorMessage: row.errorMessage,
    errorCode: row.errorCode,
    fileName: row.fileName,
    attempt: row.attempt,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
  };
}

export interface DownloadStats {
  total: number;
  completed: number;
  failed: number;
  active: number;
  queued: number;
  totalBytes: number;
}

export async function getStats(): Promise<DownloadStats> {
  const rows = await db
    .select({
      status: downloadTasks.status,
      count: sql<number>`count(*)::int`,
      bytes: sql<number>`coalesce(sum(${downloadTasks.downloadedBytes}), 0)::bigint`,
    })
    .from(downloadTasks)
    .groupBy(downloadTasks.status);
  const stats: DownloadStats = { total: 0, completed: 0, failed: 0, active: 0, queued: 0, totalBytes: 0 };
  for (const row of rows) {
    const count = Number(row.count);
    const bytes = Number(row.bytes);
    stats.total += count;
    stats.totalBytes += bytes;
    if (row.status === 'completed') stats.completed += count;
    else if (row.status === 'failed') stats.failed += count;
    else if (row.status === 'queued') stats.queued += count;
    else if (isActiveStatus(row.status)) stats.active += count;
  }
  return stats;
}
