import { describe, expect, test } from './harness';

/**
 * API route tests. The handlers are invoked directly with Request objects, so
 * no HTTP server and no external platform is involved.
 *
 * Route modules are loaded lazily because the Next.js App Router exports them
 * as server-only modules and the harness runs them under tsx.
 */

type AnalyzeRoute = typeof import('@/app/api/analyze/route');
type DownloadRoute = typeof import('@/app/api/download/route');
type BatchRoute = typeof import('@/app/api/download/batch/route');
type DownloadsRoute = typeof import('@/app/api/downloads/route');
type PlatformsRoute = typeof import('@/app/api/platforms/route');
type SettingsRoute = typeof import('@/app/api/settings/route');

interface Routes {
  analyze: AnalyzeRoute;
  download: DownloadRoute;
  batch: BatchRoute;
  downloads: DownloadsRoute;
  platforms: PlatformsRoute;
  settings: SettingsRoute;
}

let cached: Routes | null = null;
async function loadRoutes(): Promise<Routes> {
  if (cached) return cached;
  cached = {
    analyze: await import('@/app/api/analyze/route'),
    download: await import('@/app/api/download/route'),
    batch: await import('@/app/api/download/batch/route'),
    downloads: await import('@/app/api/downloads/route'),
    platforms: await import('@/app/api/platforms/route'),
    settings: await import('@/app/api/settings/route'),
  };
  return cached;
}

function post(body: unknown, ip = '203.0.113.7'): Request {
  return new Request('http://localhost:3000/api/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });
}

function get(url: string, ip = '198.51.100.9'): Request {
  return new Request(url, { headers: { 'x-forwarded-for': ip } });
}

describe('POST /api/download validation', () => {
  test('rejects invalid JSON bodies', async () => {
    const { download } = await loadRoutes();
    const response = await download.POST(
      new Request('http://localhost/api/download', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.1' },
        body: 'not-json',
      }),
    );
    const data = (await response.json()) as { error: { code: string } };
    expect(response.status).toBe(400);
    expect(data.error.code).toBe('VALIDATION');
  });

  test('rejects private network targets', async () => {
    const { download } = await loadRoutes();
    const response = await download.POST(post({ url: 'http://192.168.0.10/video.mp4', outputFormat: 'mp4' }));
    const data = (await response.json()) as { error: { code: string } };
    expect(data.error.code).toBe('BLOCKED_HOST');
  });

  test('rejects malformed container names', async () => {
    const { download } = await loadRoutes();
    const response = await download.POST(post({ url: 'https://example.com/a.mp4', outputFormat: '../../mp4' }));
    const data = (await response.json()) as { error: { code: string } };
    expect(data.error.code).toBe('VALIDATION');
  });

  test('rejects a missing URL', async () => {
    const { download } = await loadRoutes();
    const response = await download.POST(post({ outputFormat: 'mp4' }));
    expect(response.status).toBe(400);
  });
});

describe('POST /api/download/batch validation', () => {
  test('rejects an empty batch', async () => {
    const { batch } = await loadRoutes();
    const response = await batch.POST(post({ urls: [] }));
    const data = (await response.json()) as { error: { code: string } };
    expect(data.error.code).toBe('VALIDATION');
  });

  test('rejects oversized batches', async () => {
    const { batch } = await loadRoutes();
    const urls = Array.from({ length: 40 }, (_, index) => `https://example.com/${index}.mp4`);
    const response = await batch.POST(post({ urls }));
    expect(response.status).toBe(400);
  });
});

describe('POST /api/analyze', () => {
  test('returns a safe error payload for invalid URLs', async () => {
    const { analyze } = await loadRoutes();
    const response = await analyze.POST(post({ url: 'http://127.0.0.1:9000/x' }));
    const data = (await response.json()) as { error: { code: string; message: string } };
    expect(data.error.code).toBe('BLOCKED_HOST');
    // No stack traces, file paths or internal identifiers may leak.
    expect(data.error.message).not.toContain('    at ');
    expect(data.error.message).not.toContain('src/');
    expect(data.error.message).not.toContain('node_modules');
    expect(JSON.stringify(data)).not.toContain('127.0.0.1:9000');
  });

  test('GET detects the platform for the paste indicator', async () => {
    const { analyze } = await loadRoutes();
    const response = await analyze.GET(get('http://localhost/api/analyze?url=https%3A%2F%2Fyoutu.be%2Fabcd'));
    const data = (await response.json()) as { platform: string; platformLabel: string; supported: boolean };
    expect(data.platform).toBe('youtube');
    expect(data.platformLabel).toBe('YouTube');
    expect(data.supported).toBeTruthy();
  });

  test('GET reports unsupported hosts honestly', async () => {
    const { analyze } = await loadRoutes();
    const response = await analyze.GET(get('http://localhost/api/analyze?url=https%3A%2F%2Fexample.com%2Fnope'));
    const data = (await response.json()) as { platform: string; supported: boolean };
    expect(data.platform).toBe('direct');
    expect(data.supported).toBeTruthy();
  });
});

describe('GET /api/platforms', () => {
  test('lists platforms with honest capability metadata', async () => {
    const { platforms } = await loadRoutes();
    const response = await platforms.GET();
    const data = (await response.json()) as {
      platforms: { id: string; label: string; requiresExtractor: boolean; available: boolean; notes: string }[];
      engine: { available: boolean };
      ffmpeg: { available: boolean };
    };
    expect(response.status).toBe(200);
    expect(data.platforms.length).toBeGreaterThan(10);
    const youtube = data.platforms.find((platform) => platform.id === 'youtube');
    expect(youtube?.requiresExtractor).toBeTruthy();
    expect(typeof youtube?.notes).toBe('string');
    expect(typeof data.engine.available).toBe('boolean');
  });
});

describe('GET /api/downloads', () => {
  test('returns a list plus aggregate stats', async () => {
    const { downloads } = await loadRoutes();
    const response = await downloads.GET(get('http://localhost/api/downloads?limit=10'));
    const data = (await response.json()) as {
      tasks: unknown[];
      stats: { total: number; completed: number; failed: number; active: number; queued: number; totalBytes: number };
      activeCount: number;
    };
    expect(response.status).toBe(200);
    expect(Array.isArray(data.tasks)).toBeTruthy();
    expect(data.stats.total).toBeGreaterThanOrEqual(0);
    expect(typeof data.activeCount).toBe('number');
  });
});

describe('GET/PUT /api/settings', () => {
  test('returns defaults merged with stored settings', async () => {
    const { settings } = await loadRoutes();
    const response = await settings.GET();
    const data = (await response.json()) as { settings: Record<string, unknown> };
    expect(Number(data.settings.maxConcurrentDownloads)).toBeGreaterThan(0);
    expect(typeof data.settings.storageLabel).toBe('string');
    expect(JSON.stringify(data.settings)).not.toContain('postgres');
  });

  test('clamps out-of-range values on write', async () => {
    const { settings } = await loadRoutes();
    const response = await settings.PUT(
      new Request('http://localhost/api/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.5' },
        body: JSON.stringify({ maxConcurrentDownloads: 99, bandwidthLimitKbps: -5, theme: 'neon' }),
      }),
    );
    const data = (await response.json()) as {
      settings: { maxConcurrentDownloads: number; bandwidthLimitKbps: number; theme: string };
    };
    expect(data.settings.maxConcurrentDownloads).toBeLessThanOrEqual(6);
    expect(data.settings.bandwidthLimitKbps).toBe(0);
    expect(['dark', 'light', 'system']).toContain(data.settings.theme);
  });
});
