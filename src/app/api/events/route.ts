import { engine } from '@/lib/downloads/engine';
import { logger } from '@/lib/core/logger';
import { listTasks, toPublicTask } from '@/lib/downloads/store';
import type { TaskEvent } from '@/lib/downloads/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET /api/events — Server-Sent Events stream with real download progress.
 * Events carry already-sanitised task snapshots (no paths, no internals).
 */
export async function GET(request: Request) {
  engine.init();
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (event: TaskEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          closed = true;
        }
      };

      try {
        const rows = await listTasks({ limit: 60 });
        send({ type: 'update', tasks: rows.map(toPublicTask) });
      } catch (error) {
        logger.debug('initial SSE snapshot failed', { error: (error as Error).message });
      }

      const unsubscribe = engine.subscribe(send);
      const keepAlive = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(': keep-alive\n\n'));
        } catch {
          closed = true;
        }
      }, 15_000);

      const cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(keepAlive);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      request.signal.addEventListener('abort', cleanup, { once: true });
    },
  });

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    },
  });
}
