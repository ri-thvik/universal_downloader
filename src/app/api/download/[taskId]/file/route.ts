import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { downloadsDir } from '@/lib/core/config';
import { AppError } from '@/lib/core/errors';
import { getTaskRow } from '@/lib/downloads/store';
import { safeJoin } from '@/lib/core/security';
import { extensionFor } from '@/lib/core/security';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const CONTENT_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  flac: 'audio/flac',
  opus: 'audio/opus',
  ogg: 'audio/ogg',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

/**
 * GET /api/download/{task_id}/file — streams a completed file back to the
 * browser. Only files inside the downloads directory can be served, the name is
 * taken from the database (never from a client supplied path), and path
 * traversal is rejected.
 */
export async function GET(request: Request, context: { params: Promise<{ taskId: string }> }) {
  try {
    const { taskId } = await context.params;
    const row = await getTaskRow(taskId);
    if (!row) throw new AppError('TASK_NOT_FOUND', undefined, 404);
    if (row.status !== 'completed' || !row.fileName) {
      throw new AppError('VALIDATION', 'this download has not finished yet', 409);
    }
    const filePath = safeJoin(downloadsDir, row.fileName);
    const stats = fs.statSync(filePath);
    const ext = extensionFor(path.extname(row.fileName));
    const inline = new URL(request.url).searchParams.get('inline') === '1';
    const stream = Readable.toWeb(fs.createReadStream(filePath)) as ReadableStream<Uint8Array>;
    return new Response(stream, {
      headers: {
        'content-type': CONTENT_TYPES[ext] ?? 'application/octet-stream',
        'content-length': String(stats.size),
        'accept-ranges': 'none',
        'cache-control': 'no-store',
        'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(row.fileName)}"`,
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      return Response.json(error.toJSON(), { status: error.status });
    }
    return Response.json({ error: { code: 'INTERNAL', message: 'unable to read the requested file' } }, { status: 500 });
  }
}
