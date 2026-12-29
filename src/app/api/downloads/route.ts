import { guardRate, jsonError, jsonOk, asStringArray } from '@/lib/api/http';
import { limits } from '@/lib/core/config';
import { engine } from '@/lib/downloads/engine';
import { clearHistory, getStats, listTasks, toPublicTask } from '@/lib/downloads/store';
import type { TaskStatus } from '@/lib/downloads/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const VALID: TaskStatus[] = ['queued', 'downloading', 'converting', 'completed', 'failed', 'cancelled', 'paused'];

/** GET /api/downloads?status=...&search=...&limit=... — queue + history. */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const statusParam = asStringArray(params.get('status')?.split(',') ?? undefined, 8);
    const statuses = statusParam.filter((value): value is TaskStatus => VALID.includes(value as TaskStatus));
    const rows = await listTasks({
      status: statuses.length ? statuses : undefined,
      batchId: params.get('batchId') ?? undefined,
      search: params.get('search') ?? undefined,
      limit: Number(params.get('limit') ?? 100),
      offset: Number(params.get('offset') ?? 0),
    });
    const stats = await getStats();
    return jsonOk({ tasks: rows.map(toPublicTask), stats, activeCount: engine.activeCount() });
  } catch (error) {
    return jsonError(error);
  }
}

/** DELETE /api/downloads — clear finished history rows. */
export async function DELETE(request: Request) {
  try {
    guardRate(request, 'clear-history', 20);
    const removed = await clearHistory();
    return jsonOk({ removed });
  } catch (error) {
    return jsonError(error);
  }
}
