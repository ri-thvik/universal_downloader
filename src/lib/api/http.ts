import { AppError, toPublicError } from '@/lib/core/errors';
import { logger } from '@/lib/core/logger';
import { clientIp, rateLimit } from '@/lib/core/rate-limit';

/** Shared helpers for the REST API: bodies, rate limits, safe error payloads. */

export async function readJson<T>(request: Request): Promise<T> {
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object') throw new AppError('VALIDATION', 'JSON object expected');
    return body as T;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('VALIDATION', 'invalid JSON body');
  }
}

export function requireString(value: unknown, field: string, maxLength = 2048): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError('VALIDATION', `${field} is required`);
  }
  if (value.length > maxLength) {
    throw new AppError('VALIDATION', `${field} is too long`);
  }
  return value.trim();
}

export function optionalString(value: unknown, field: string, maxLength = 4096): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new AppError('VALIDATION', `${field} must be a string`);
  return value.slice(0, maxLength);
}

export function guardRate(request: Request, bucket: string, maxHits: number): void {
  const result = rateLimit(`${bucket}:${clientIp(request)}`, maxHits);
  if (!result.allowed) {
    throw new AppError('RATE_LIMITED', `retry in ${result.retryAfterSeconds}s`, 429);
  }
}

export function jsonOk<T>(data: T, init?: ResponseInit): Response {
  return Response.json(data as unknown as Record<string, unknown>, {
    ...init,
    headers: { 'cache-control': 'no-store', ...(init?.headers ?? {}) },
  });
}

/** Converts every failure into a safe JSON payload (no stack traces, no paths). */
export function jsonError(error: unknown): Response {
  const { code, message, status } = toPublicError(error);
  if (code === 'INTERNAL') {
    logger.error('unhandled API failure', { detail: (error as Error)?.message });
  } else {
    logger.debug('api failure', { code, detail: (error as Error)?.message });
  }
  return Response.json({ error: { code, message } }, { status, headers: { 'cache-control': 'no-store' } });
}

export function asStringArray(value: unknown, max = 10): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string').slice(0, max);
}
