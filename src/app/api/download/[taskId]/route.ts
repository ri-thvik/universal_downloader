import { jsonError, jsonOk } from '@/lib/api/http';
import { AppError } from '@/lib/core/errors';
import { getTaskRow, toPublicTask } from '@/lib/downloads/store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/download/{task_id} — current task state. */
export async function GET(_request: Request, context: { params: Promise<{ taskId: string }> }) {
  try {
    const { taskId } = await context.params;
    const row = await getTaskRow(taskId);
    if (!row) throw new AppError('TASK_NOT_FOUND', undefined, 404);
    return jsonOk({ task: toPublicTask(row) });
  } catch (error) {
    return jsonError(error);
  }
}
