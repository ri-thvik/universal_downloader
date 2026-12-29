/**
 * Live smoke test for the download engine (real network, real files).
 *
 *   npx tsx scripts/smoke.ts
 *
 * Verifies: metadata extraction, format discovery, yt-dlp download + FFmpeg
 * merge/transcode, direct HTTP streaming, and task bookkeeping.
 */
import 'dotenv/config';
import { engine } from '@/lib/downloads/engine';
import { analyzeUrl } from '@/lib/platforms';
import { getTaskRow } from '@/lib/downloads/store';
import { logger } from '@/lib/core/logger';

const terminal = new Set(['completed', 'failed', 'cancelled']);

async function waitFor(taskId: string, timeoutMs = 240_000) {
  const deadline = Date.now() + timeoutMs;
  let lastProgress = -1;
  while (Date.now() < deadline) {
    const row = await getTaskRow(taskId);
    if (!row) throw new Error('task vanished');
    const progress = Math.round(row.progress * 100);
    if (progress !== lastProgress || row.status !== 'downloading') {
      logger.info(`  status=${row.status} phase=${row.phase ?? '-'} ${progress}% ${row.downloadedBytes}/${row.totalBytes ?? '?'} bytes`);
      lastProgress = progress;
    }
    if (terminal.has(row.status)) return row;
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }
  throw new Error('timeout waiting for task');
}

async function main() {
  logger.info('1) analysing a real YouTube URL');
  const info = await analyzeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  logger.info(`   title="${info.title}" author=${info.author} duration=${info.durationSeconds}s`);
  logger.info(`   formats: ${info.formats.length}`);
  for (const format of info.formats.slice(0, 4)) {
    logger.info(`   - ${format.kind} ${format.label} ${format.container} ${format.sizeBytes ?? 'unknown'} bytes`);
  }

  logger.info('2) downloading the best mp4 (yt-dlp + ffmpeg merge)');
  const video = await engine.submit({
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    outputFormat: 'mp4',
    quality: 'best',
    mediaType: 'video',
    title: info.title,
    thumbnail: info.thumbnail ?? null,
    durationSeconds: info.durationSeconds,
    platform: 'youtube',
  });
  const videoResult = await waitFor(video.id);

  logger.info('3) extracting audio as mp3');
  const audio = await engine.submit({
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    outputFormat: 'mp3',
    quality: '128kbps',
    mediaType: 'audio',
    title: `${info.title} (audio)`,
    durationSeconds: info.durationSeconds,
    platform: 'youtube',
  });
  const audioResult = await waitFor(audio.id);

  logger.info('4) streaming a direct image file');
  const image = await engine.submit({
    url: 'https://picsum.photos/id/1/300/200.jpg',
    outputFormat: 'png',
    quality: 'original',
    mediaType: 'image',
    title: 'Sample photograph',
    platform: 'direct',
  });
  const imageResult = await waitFor(image.id);

  logger.info('---- results ----');
  for (const [label, row] of [
    ['video', videoResult],
    ['audio', audioResult],
    ['image', imageResult],
  ] as const) {
    logger.info(`${label}: ${row.status} ${row.fileName ?? ''} ${row.totalBytes ?? 0} bytes ${row.errorCode ?? ''}`);
  }

  if (videoResult.status !== 'completed' || audioResult.status !== 'completed' || imageResult.status !== 'completed') {
    throw new Error('smoke test finished with a non-completed task');
  }
  logger.info('SMOKE TEST PASSED');
  process.exit(0);
}

main().catch((error) => {
  logger.error('smoke test failed', { error: (error as Error).message });
  process.exit(1);
});
