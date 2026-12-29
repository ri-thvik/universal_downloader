import { describe, expect, test } from './harness';
import { mapYtDlpInfo } from '@/lib/platforms/adapters/ytdlp-adapter';
import { estimateTargetSize, AUDIO_TARGETS, VIDEO_TARGETS } from '@/lib/media/ffmpeg';

const VIDEO_ONLY = {
  format_id: '137',
  ext: 'mp4',
  vcodec: 'avc1.640028',
  acodec: 'none',
  height: 1080,
  width: 1920,
  fps: 30,
  filesize: 10485760,
  url: 'https://example.com/137',
};

const AUDIO_ONLY = {
  format_id: '140',
  ext: 'm4a',
  vcodec: 'none',
  acodec: 'mp4a.40.2',
  abr: 128,
  filesize: 1048576,
  url: 'https://example.com/140',
};

const PROGRESSIVE = {
  format_id: '18',
  ext: 'mp4',
  vcodec: 'avc1.42001E',
  acodec: 'mp4a.40.2',
  height: 360,
  filesize: 2097152,
  url: 'https://example.com/18',
};

const DRM_FORMAT = { ...VIDEO_ONLY, format_id: '666', has_drm: true, height: 2160 };

describe('yt-dlp metadata mapping', () => {
  test('exposes video and audio formats and flags merge requirements', () => {
    const info = mapYtDlpInfo('https://youtu.be/abc', 'youtube', {
      title: 'Test video',
      uploader: 'Author',
      duration: 120,
      thumbnail: 'https://example.com/thumb.jpg',
      webpage_url: 'https://www.youtube.com/watch?v=abc',
      formats: [VIDEO_ONLY, AUDIO_ONLY, PROGRESSIVE],
    });
    expect(info.mediaType).toBe('video');
    expect(info.title).toBe('Test video');
    expect(info.durationSeconds).toBe(120);
    expect(info.formats.length).toBeGreaterThanOrEqual(3);
    // Sorted best-first: no format may be higher than the previous one.
    const heights = info.formats.filter((format) => format.kind === 'video').map((format) => format.height ?? 0);
    for (let index = 1; index < heights.length; index += 1) {
      expect(heights[index]).toBeLessThanOrEqual(heights[index - 1]);
    }
    const best = info.formats[0];
    expect(best.hasAudio).toBeFalsy();
    expect(best.needsMerge).toBeTruthy();
    expect(best.id).toContain('+bestaudio');
  });

  test('drops DRM protected formats entirely', () => {
    const info = mapYtDlpInfo('https://youtu.be/abc', 'youtube', {
      title: 'DRM test',
      formats: [DRM_FORMAT, VIDEO_ONLY],
    });
    expect(info.formats.some((format) => format.id.startsWith('666'))).toBeFalsy();
  });

  test('never invents resolutions that the extractor did not report', () => {
    const info = mapYtDlpInfo('https://youtu.be/abc', 'youtube', {
      title: 'Resolutions',
      formats: [{ ...VIDEO_ONLY, format_id: '137', height: 1080 }, { ...VIDEO_ONLY, format_id: '135', height: 480 }],
    });
    const labels = info.formats.filter((format) => format.kind === 'video').map((format) => format.label);
    expect(labels).toContain('1080p');
    expect(labels).toContain('480p');
    expect(labels).not.toContain('2160p');
    expect(labels).not.toContain('720p');
  });

  test('maps playlists to a collection with entries', () => {
    const info = mapYtDlpInfo('https://youtube.com/playlist?list=1', 'youtube', {
      _type: 'playlist',
      title: 'My list',
      entries: [
        { id: 'a', title: 'First', webpage_url: 'https://youtube.com/watch?v=a', duration: 10 },
        { id: 'b', title: 'Second', webpage_url: 'https://youtube.com/watch?v=b', duration: 20 },
      ],
    });
    expect(info.mediaType).toBe('collection');
    expect(info.entries).toHaveLength(2);
    expect(info.entries?.[0].title).toBe('First');
    expect(info.warnings[0]).toContain('collection');
  });

  test('handles image posts', () => {
    const info = mapYtDlpInfo('https://instagram.com/p/1', 'instagram', {
      title: 'Post',
      formats: [{ format_id: 'img', ext: 'jpg', vcodec: 'none', acodec: 'none', url: 'https://cdn/1.jpg', width: 1080 }],
    });
    expect(info.mediaType).toBe('image');
    expect(info.formats[0].container).toBe('jpg');
    expect(info.formats[0].label).toBe('Original');
  });

  test('reports when a platform exposes no downloadable format', () => {
    expect(() =>
      mapYtDlpInfo('https://twitter.com/x/status/1', 'twitter', { title: 'Empty', formats: [] }),
    ).toThrow('no downloadable format');
  });
});

describe('size estimation', () => {
  test('uses the reported size when available', () => {
    expect(estimateTargetSize({ kind: 'video', sizeBytes: 5000 }, 'mp4', 100)).toBe(5000);
  });

  test('falls back to a bitrate model for audio', () => {
    const value = estimateTargetSize({ kind: 'audio', abr: 320 }, 'mp3', 60);
    expect(value).toBeGreaterThan(1_000_000);
    expect(value).toBeLessThan(3_000_000);
    const lossless = estimateTargetSize({ kind: 'audio' }, 'wav', 60);
    expect(lossless).toBeGreaterThan(value as number);
  });

  test('returns undefined when the duration is unknown', () => {
    expect(estimateTargetSize({ kind: 'video' }, 'mp4', null)).toBeUndefined();
  });

  test('audio and video target sets are disjoint and complete', () => {
    for (const target of ['mp3', 'm4a', 'aac', 'wav', 'flac', 'opus', 'ogg']) expect(AUDIO_TARGETS.has(target)).toBeTruthy();
    for (const target of ['mp4', 'webm', 'mkv', 'mov']) expect(VIDEO_TARGETS.has(target)).toBeTruthy();
    for (const target of AUDIO_TARGETS) expect(VIDEO_TARGETS.has(target)).toBeFalsy();
  });
});
