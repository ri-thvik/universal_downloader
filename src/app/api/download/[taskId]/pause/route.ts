import { guardRate, jsonError, jsonOk } from '@/lib/api/http';
import { engine } from '@/lib/downloads/engine';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST /api/download/{task_id}/pause — pause an in-flight download. */
export async function POST(request: Request, context: { params: Promise<{ taskId: string }> }) {
  try {
    guardRate(request, 'pause', 60);
    const { taskId } = await context.params;
    const task = await engine.pause(taskId);
    return jsonOk({ task });
  } catch (error) {
    return jsonError(error);
  }
}
