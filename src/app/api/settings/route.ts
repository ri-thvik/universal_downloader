import { guardRate, jsonError, jsonOk, readJson } from '@/lib/api/http';
import { limits } from '@/lib/core/config';
import { getSettings, updateSettings, type AppConfig } from '@/lib/settings';
import { engine } from '@/lib/downloads/engine';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/settings — persisted preferences (never secrets, never paths). */
export async function GET() {
  try {
    const settings = await getSettings();
    return jsonOk({
      settings,
      limits: { maxConcurrent: limits.maxConcurrency, maxBatchItems: limits.maxBatchItems, maxFileMb: limits.maxFileMb },
    });
  } catch (error) {
    return jsonError(error);
  }
}

/** PUT /api/settings — partial update with server side validation/clamping. */
export async function PUT(request: Request) {
  try {
    guardRate(request, 'settings', 40);
    const body = await readJson<Partial<AppConfig>>(request);
    const settings = await updateSettings(body);
    void engine.applySettings(settings);
    return jsonOk({ settings });
  } catch (error) {
    return jsonError(error);
  }
}
