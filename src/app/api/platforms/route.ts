import { PLATFORMS } from '@/lib/platforms';
import { engineStatus } from '@/lib/platforms/ytdlp';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/platforms — supported platforms + live engine capabilities. */
export async function GET() {
  try {
    const status = await engineStatus();
    return Response.json({
      platforms: PLATFORMS.map((platform) => ({
        id: platform.id,
        label: platform.label,
        emoji: platform.emoji,
        accent: platform.accent,
        mediaTypes: platform.mediaTypes,
        notes: platform.notes,
        requiresExtractor: platform.engine === 'ytdlp',
        // Extraction-based platforms only work when the engine is installed.
        available: platform.engine === 'direct' ? true : status.available,
      })),
      engine: {
        available: status.available,
        version: status.version,
        detail: status.detail,
      },
      ffmpeg: {
        available: status.ffmpeg ?? false,
        version: status.ffmpegVersion,
      },
    });
  } catch (error) {
    return Response.json(
      { error: { code: 'INTERNAL', message: 'unable to read platform registry' } },
      { status: 500 },
    );
  }
}
