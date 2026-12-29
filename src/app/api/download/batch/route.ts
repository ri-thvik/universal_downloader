import { guardRate, jsonError, jsonOk, optionalString, readJson, requireString } from '@/lib/api/http';
import { limits } from '@/lib/core/config';
import { AppError } from '@/lib/core/errors';
import { engine } from '@/lib/downloads/engine';
import type { PublicTask } from '@/lib/downloads/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface BatchBody {
  urls?: string[];
  items?: { url: string; formatId?: string; outputFormat?: string; mediaType?: string; title?: string; totalBytes?: number }[];
  outputFormat?: string;
  quality?: string;
  mediaType?: string;
}

/**
 * POST /api/download/batch — queue many downloads at once.
 * Concurrency is enforced by the engine, not here, so remote hosts are never
 * hammered with more requests than the configured limit.
 */
export async function POST(request: Request) {
  try {
    guardRate(request, 'batch', Math.max(2, Math.floor(limits.downloadRate / 2)));
    const body = await readJson<BatchBody>(request);
    const defaultFormat = (optionalString(body.outputFormat, 'outputFormat', 12) ?? 'original').toLowerCase();
    const defaultQuality = optionalString(body.quality, 'quality', 40) ?? undefined;
    const defaultMediaType = optionalString(body.mediaType, 'mediaType', 12);

    const rawItems: NonNullable<BatchBody['items']> =
      Array.isArray(body.items) && body.items.length
        ? body.items
        : (body.urls ?? []).map((url) => ({ url }));
    if (!rawItems.length) throw new AppError('VALIDATION', 'no URLs supplied');
    if (rawItems.length > limits.maxBatchItems) {
      throw new AppError('VALIDATION', `batch is limited to ${limits.maxBatchItems} URLs per request`);
    }

    const batchId = crypto.randomUUID();
    const tasks: PublicTask[] = [];
    const failures: { url: string; message: string }[] = [];

    for (const item of rawItems) {
      try {
        const url = requireString(item?.url, 'url', 2048);
        const task = await engine.submit({
          url,
          formatId: optionalString(item.formatId, 'formatId', 200) ?? undefined,
          outputFormat: (optionalString(item.outputFormat, 'outputFormat', 12) ?? defaultFormat).toLowerCase(),
          quality: defaultQuality,
          mediaType: defaultMediaType === 'audio' || defaultMediaType === 'image' || defaultMediaType === 'video'
            ? (defaultMediaType as 'video' | 'audio' | 'image')
            : undefined,
          title: optionalString(item.title, 'title', 200) ?? undefined,
          totalBytes: Number.isFinite(Number(item.totalBytes)) ? Math.round(Number(item.totalBytes)) : null,
          batchId,
        });
        tasks.push(task);
      } catch (error) {
        failures.push({
          url: String(item?.url ?? '').slice(0, 200),
          message: error instanceof Error ? error.message : 'unknown failure',
        });
      }
    }

    if (!tasks.length) throw new AppError('VALIDATION', 'every URL in the batch was rejected');

    return jsonOk(
      {
        batchId,
        queued: tasks.length,
        failed: failures.length,
        failures,
        tasks,
      },
      { status: 201 },
    );
  } catch (error) {
    return jsonError(error);
  }
}
