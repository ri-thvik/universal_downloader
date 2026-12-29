import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { app } from '@/lib/core/config';
import { engineStatus } from '@/lib/platforms/ytdlp';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/health — liveness probe (database + media engine summary). */
export async function GET() {
  try {
    await db.execute(sql`select 1`);
    const status = await engineStatus();
    return Response.json(
      {
        ok: true,
        version: app.version,
        database: 'up',
        extractor: status.available ? 'available' : 'unavailable',
        extractorVersion: status.version ?? null,
        ffmpeg: status.ffmpeg ? 'available' : 'unavailable',
      },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch {
    return Response.json({ ok: false, database: 'down' }, { status: 500 });
  }
}
