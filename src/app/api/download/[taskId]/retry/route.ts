import { guardRate, jsonError, jsonOk } from '@/lib/api/http';
import { engine } from '@/lib/downloads/engine';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST /api/download/{task_id}/retry — requeue a failed/cancelled task. */
export async function POST(request: Request, context: { params: Promise<{ taskId: string }> }) {
  try {
    guardRate(request, 'retry', 40);
    const { taskId } = await context.params;
    const task = await engine.retry(taskId);
    return jsonOk({ task });
  } catch (error) {
    return jsonError(error);
  }
}
