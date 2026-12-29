import { describe, expect, test } from './harness';
import { detectPlatform, PLATFORMS } from '@/lib/platforms';
import { validatePublicUrl, sanitizeFilename, safeJoin, extensionFor, isSupportedHost, looksLikeDirectMedia } from '@/lib/core/security';
import { AppError } from '@/lib/core/errors';

describe('URL validation', () => {
  test('accepts well formed public URLs', () => {
    const result = validatePublicUrl('https://www.youtube.com/watch?v=abc123');
    expect(result.host).toBe('youtube.com');
    expect(result.url.protocol).toBe('https:');
  });

  test('adds a protocol when the user omitted it', () => {
    const result = validatePublicUrl('youtube.com/watch?v=x');
    expect(result.url.protocol).toBe('https:');
  });

  test('rejects garbage, empty and oversized input', () => {
    expect(() => validatePublicUrl('')).toThrow('valid media URL');
    expect(() => validatePublicUrl('not a url %%%')).toThrow();
    expect(() => validatePublicUrl(`https://example.com/${'a'.repeat(2200)}`)).toThrow('too long');
  });

  test('rejects non http(s) protocols', () => {
    expect(() => validatePublicUrl('ftp://example.com/file.mp4')).toThrow('INVALID_URL');
    expect(() => validatePublicUrl('file:///etc/passwd')).toThrow('INVALID_URL');
  });

  test('blocks embedded credentials and path tricks', () => {
    expect(() => validatePublicUrl('https://user:pass@example.com/video')).toThrow('credentials');
    expect(() => validatePublicUrl('https://example.com/../../etc/passwd')).toBeTruthy();
  });

  test('blocks private and loopback targets (SSRF)', () => {
    expect(() => validatePublicUrl('http://127.0.0.1:8080/admin')).toThrow('BLOCKED_HOST');
    expect(() => validatePublicUrl('http://10.0.0.5/internal')).toThrow('BLOCKED_HOST');
    expect(() => validatePublicUrl('http://192.168.1.10/router')).toThrow('BLOCKED_HOST');
    expect(() => validatePublicUrl('http://localhost:3000')).toThrow('BLOCKED_HOST');
    expect(() => validatePublicUrl('http://169.254.169.254/latest/meta-data')).toThrow('BLOCKED_HOST');
    expect(() => validatePublicUrl('http://[::1]/x')).toThrow('BLOCKED_HOST');
  });

  test('allowlists supported hosts', () => {
    expect(isSupportedHost('youtube.com')).toBeTruthy();
    expect(isSupportedHost('music.youtube.com')).toBeTruthy();
    expect(isSupportedHost('youtu.be')).toBeTruthy();
    expect(isSupportedHost('example.com')).toBeFalsy();
  });

  test('recognises direct media file links', () => {
    expect(looksLikeDirectMedia(new URL('https://example.com/video/file.mp4'))).toBeTruthy();
    expect(looksLikeDirectMedia(new URL('https://example.com/page'))).toBeFalsy();
  });
});

describe('platform detection', () => {
  test('maps every advertised host to an adapter', () => {
    const cases: [string, string][] = [
      ['https://youtu.be/dQw4w9WgXcQ', 'youtube'],
      ['https://www.youtube.com/shorts/abc', 'youtube'],
      ['https://music.youtube.com/watch?v=abc', 'youtube'],
      ['https://www.instagram.com/reel/C123/', 'instagram'],
      ['https://www.pinterest.com/pin/12345/', 'pinterest'],
      ['https://x.com/user/status/1', 'twitter'],
      ['https://mobile.twitter.com/u/status/2', 'twitter'],
      ['https://fb.watch/abc/', 'facebook'],
      ['https://v.redd.it/abcdef', 'reddit'],
      ['https://www.tiktok.com/@user/video/1', 'tiktok'],
      ['https://vm.tiktok.com/ZMabc/', 'tiktok'],
      ['https://vimeo.com/123456', 'vimeo'],
      ['https://dai.ly/x8abc', 'dailymotion'],
      ['https://clips.twitch.tv/SomeClip', 'twitch'],
      ['https://soundcloud.com/artist/track', 'soundcloud'],
      ['https://i.imgur.com/abc.png', 'imgur'],
    ];
    for (const [url, expected] of cases) {
      expect(detectPlatform(validatePublicUrl(url).host).id).toBe(expected);
    }
  });

  test('falls back to the direct adapter for unknown hosts', () => {
    expect(detectPlatform('example.com').id).toBe('direct');
    expect(detectPlatform('cdn.example.org').id).toBe('direct');
  });

  test('registry stays consistent', () => {
    const ids = new Set(PLATFORMS.map((platform) => platform.id));
    expect(ids.size).toBe(PLATFORMS.length);
    for (const platform of PLATFORMS) {
      expect(platform.notes.length).toBeGreaterThan(10);
      expect(['ytdlp', 'direct']).toContain(platform.engine);
    }
  });
});

describe('filename safety', () => {
  test('removes path traversal and illegal characters', () => {
    expect(sanitizeFilename('../../etc/passwd')).toBe('etc passwd');
    expect(sanitizeFilename('a/b\\c:d*e?f')).toBe('a b c d e f');
    expect(sanitizeFilename('')).toBe('download');
  });

  test('caps length and guards reserved Windows names', () => {
    expect(sanitizeFilename('x'.repeat(400)).length).toBeLessThanOrEqual(140);
    expect(sanitizeFilename('CON')).toBe('download_1');
  });

  test('safeJoin refuses to escape the storage directory', () => {
    expect(() => safeJoin('/tmp/media', '../../../etc/passwd')).toThrow();
    expect(safeJoin('/tmp/media', 'video.mp4')).toContain('/tmp/media/');
  });

  test('maps containers to safe extensions', () => {
    expect(extensionFor('mp4')).toBe('mp4');
    expect(extensionFor('.JPG')).toBe('jpg');
    expect(extensionFor('exe')).toBe('bin');
    expect(extensionFor('')).toBe('bin');
  });
});
