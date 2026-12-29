import { guardRate, jsonError, jsonOk, optionalString, readJson, requireString } from '@/lib/api/http';
import { limits } from '@/lib/core/config';
import { AppError } from '@/lib/core/errors';
import { engine } from '@/lib/downloads/engine';
import { validatePublicUrl } from '@/lib/core/security';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface DownloadBody {
  url?: string;
  formatId?: string;
  outputFormat?: string;
  quality?: string;
  mediaType?: string;
  title?: string;
  author?: string;
  thumbnail?: string;
  durationSeconds?: number;
  totalBytes?: number;
}

/** POST /api/download — queue a single download task. */
export async function POST(request: Request) {
  try {
    guardRate(request, 'download', limits.downloadRate);
    const body = await readJson<DownloadBody>(request);
    const url = requireString(body.url, 'url');
    const formatId = optionalString(body.formatId, 'formatId', 200);
    const outputFormat = requireString(body.outputFormat ?? 'original', 'outputFormat', 12).toLowerCase();

    if (outputFormat && !/^[a-z0-9]{2,8}$/.test(outputFormat)) {
      throw new AppError('VALIDATION', 'outputFormat looks invalid');
    }
    const { host } = validatePublicUrl(url);

    const task = await engine.submit({
      url,
      formatId,
      outputFormat,
      quality: optionalString(body.quality, 'quality', 40) ?? undefined,
      mediaType: (['video', 'audio', 'image'] as const).includes(body.mediaType as 'video')
        ? (body.mediaType as 'video' | 'audio' | 'image')
        : undefined,
      title: optionalString(body.title, 'title', 200) ?? undefined,
      author: optionalString(body.author, 'author', 200) ?? null,
      thumbnail: optionalString(body.thumbnail, 'thumbnail', 600) ?? null,
      durationSeconds: Number.isFinite(Number(body.durationSeconds)) ? Math.round(Number(body.durationSeconds)) : null,
      totalBytes: Number.isFinite(Number(body.totalBytes)) ? Math.round(Number(body.totalBytes)) : null,
      platform: host,
    });
    return jsonOk({ task }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
