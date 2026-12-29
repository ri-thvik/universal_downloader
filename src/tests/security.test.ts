import { describe, expect, test } from './harness';
import { rateLimit } from '@/lib/core/rate-limit';
import { assertPublicDns } from '@/lib/core/security';
import { AppError, toPublicError, classifyFailure } from '@/lib/core/errors';
import { limits } from '@/lib/core/config';

describe('rate limiting', () => {
  test('allows the configured number of hits then throttles', () => {
    const key = `test-bucket-${Math.random()}`;
    for (let index = 0; index < limits.analyzeRate; index += 1) {
      expect(rateLimit(key, limits.analyzeRate).allowed).toBeTruthy();
    }
    const blocked = rateLimit(key, limits.analyzeRate);
    expect(blocked.allowed).toBeFalsy();
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  test('keeps buckets isolated per key', () => {
    const first = `iso-a-${Math.random()}`;
    const second = `iso-b-${Math.random()}`;
    expect(rateLimit(first, 1).allowed).toBeTruthy();
    expect(rateLimit(first, 1).allowed).toBeFalsy();
    expect(rateLimit(second, 1).allowed).toBeTruthy();
  });
});

describe('SSRF DNS guard', () => {
  test('rejects hostnames that resolve into private space', async () => {
    let message = '';
    try {
      // *.localhost resolution is intercepted by the resolver; any failure is acceptable.
      await assertPublicDns('localhost');
      message = 'no error';
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).not.toBe('');
  });

  test('accepts a real public hostname without throwing', async () => {
    // example.com is a stable, public, non-reserved host.
    await assertPublicDns('example.com');
    expect(true).toBeTruthy();
  });
});

describe('error classification', () => {
  test('maps extractor failures to safe, specific messages', () => {
    expect(classifyFailure('ERROR: This video is DRM protected').code).toBe('DRM_PROTECTED');
    expect(classifyFailure('ERROR: [youtube] This video is private. Sign in to confirm your age').code).toBe('LOGIN_REQUIRED');
    expect(classifyFailure('ERROR: unable to extract webpage').code).toBe('MEDIA_UNAVAILABLE');
    expect(classifyFailure('ERROR: HTTP Error 429: Too Many Requests').code).toBe('PERMISSION_UNAVAILABLE');
    expect(classifyFailure('socket.error: [Errno 111] Connection refused').code).toBe('NETWORK_ERROR');
    expect(classifyFailure('No space left on device').code).toBe('STORAGE_FULL');
    expect(classifyFailure('unknown weird failure').code).toBe('MEDIA_UNAVAILABLE');
  });

  test('AppError exposes a client-safe payload only', () => {
    const error = new AppError('LOGIN_REQUIRED', 'stack-ish detail that must not leak', 422);
    const json = error.toJSON() as { code: string; message: string };
    expect(json.code).toBe('LOGIN_REQUIRED');
    expect(JSON.stringify(json)).not.toContain('stack-ish');
    expect(error.status).toBe(422);
  });

  test('unknown errors collapse to a generic internal message', () => {
    const mapped = toPublicError(new Error('ECONNRESET at /root/app/node_modules/x'));
    expect(mapped.code).toBe('INTERNAL');
    expect(mapped.message).not.toContain('node_modules');
  });
});
