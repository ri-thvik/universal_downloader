/**
 * Centralised, user-safe error model.
 *
 * Technical details are logged server side (see logger.ts) while the client
 * only ever receives a short, actionable message — never stack traces or
 * internal paths.
 */
export type ErrorCode =
  | 'INVALID_URL'
  | 'UNSUPPORTED_SITE'
  | 'BLOCKED_HOST'
  | 'MEDIA_UNAVAILABLE'
  | 'PERMISSION_UNAVAILABLE'
  | 'LOGIN_REQUIRED'
  | 'DRM_PROTECTED'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'CONVERSION_FAILED'
  | 'STORAGE_FULL'
  | 'UNSUPPORTED_FORMAT'
  | 'CANCELLED'
  | 'RATE_LIMITED'
  | 'TASK_NOT_FOUND'
  | 'ENGINE_UNAVAILABLE'
  | 'SIZE_LIMIT'
  | 'VALIDATION'
  | 'INTERNAL';

const messages: Record<ErrorCode, string> = {
  INVALID_URL: 'That does not look like a valid media URL. Paste a full https:// link and try again.',
  UNSUPPORTED_SITE: 'This website is not supported yet. Check the supported platforms list for details.',
  BLOCKED_HOST: 'That address points at a private or non-public network and was blocked for security reasons.',
  MEDIA_UNAVAILABLE: 'The media could not be found. It may have been deleted, renamed, or region locked.',
  PERMISSION_UNAVAILABLE:
    'This platform does not provide a permitted download mechanism for that item, so it cannot be fetched.',
  LOGIN_REQUIRED: 'This item is private or requires an account login. Only public or authorised media can be downloaded.',
  DRM_PROTECTED: 'This stream is protected by DRM. Bypassing DRM is not supported and would be unlawful.',
  NETWORK_ERROR: 'The network request failed. Check your connection and try again.',
  TIMEOUT: 'The operation took too long and was stopped. Please try again.',
  CONVERSION_FAILED: 'The media conversion failed. Try a different output format.',
  STORAGE_FULL: 'There is not enough free disk space to store this download.',
  UNSUPPORTED_FORMAT: 'The requested output format is not available for this media.',
  CANCELLED: 'The download was cancelled.',
  RATE_LIMITED: 'Too many requests in a short period. Please wait a moment and try again.',
  TASK_NOT_FOUND: 'That download task no longer exists.',
  ENGINE_UNAVAILABLE:
    'The media extraction engine is unavailable. Install FFmpeg and yt-dlp (see README → FFmpeg installation).',
  SIZE_LIMIT: 'The file exceeds the configured maximum download size.',
  VALIDATION: 'The request could not be validated.',
  INTERNAL: 'Something went wrong while processing your request. Please try again.',
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly detail?: string;

  constructor(code: ErrorCode, detail?: string, status = 400) {
    super(messages[code]);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.detail = detail;
  }

  /** Client-facing payload (no stack, no paths). */
  toJSON() {
    return { code: this.code, message: this.message };
  }
}

export function toPublicError(error: unknown): { code: ErrorCode; message: string; status: number } {
  if (error instanceof AppError) {
    return { code: error.code, message: error.message, status: error.status };
  }
  if (error && typeof error === 'object' && 'code' in error && 'message' in error) {
    const maybe = error as { code?: unknown; message?: unknown; status?: unknown };
    if (typeof maybe.code === 'string' && maybe.code in messages) {
      return {
        code: maybe.code as ErrorCode,
        message: typeof maybe.message === 'string' ? maybe.message : messages[maybe.code as ErrorCode],
        status: typeof maybe.status === 'number' ? maybe.status : 500,
      };
    }
  }
  return { code: 'INTERNAL', message: messages.INTERNAL, status: 500 };
}

/** Maps low level extractor/ffmpeg/network failures into our error vocabulary. */
export function classifyFailure(raw: string): { code: ErrorCode; message: string } {
  const text = raw.toLowerCase();
  const has = (...needles: string[]) => needles.some((needle) => text.includes(needle));

  if (has('drm', 'encrypted media', 'is not a supported drm')) {
    return { code: 'DRM_PROTECTED', message: messages.DRM_PROTECTED };
  }
  if (has('login required', 'private video', 'private account', 'sign in to confirm', 'authentication required', 'members-only', 'cookies')) {
    return { code: 'LOGIN_REQUIRED', message: messages.LOGIN_REQUIRED };
  }
  if (has('unsupported url', 'no video formats', 'no media found', 'unable to extract', 'not a valid url')) {
    return { code: 'MEDIA_UNAVAILABLE', message: messages.MEDIA_UNAVAILABLE };
  }
  if (has('http error 404', '404', 'not found', 'removed', 'unavailable', 'deleted')) {
    return { code: 'MEDIA_UNAVAILABLE', message: messages.MEDIA_UNAVAILABLE };
  }
  if (has('http error 403', '403', 'forbidden', 'rate limit', 'too many requests', '429')) {
    return { code: 'PERMISSION_UNAVAILABLE', message: messages.PERMISSION_UNAVAILABLE };
  }
  if (has('timed out', 'timeout', 'etimedout', 'econnaborted')) {
    return { code: 'TIMEOUT', message: messages.TIMEOUT };
  }
  if (has('enospc', 'no space left', 'disk quota')) {
    return { code: 'STORAGE_FULL', message: messages.STORAGE_FULL };
  }
  if (has('econnrefused', 'connection refused', 'econnreset', 'connection reset', 'getaddrinfo', 'enotfound', 'network', 'eai_again')) {
    return { code: 'NETWORK_ERROR', message: messages.NETWORK_ERROR };
  }
  if (has('invalid data', 'conversion failed', 'error while opening encoder', 'unknown encoder')) {
    return { code: 'CONVERSION_FAILED', message: messages.CONVERSION_FAILED };
  }
  return { code: 'MEDIA_UNAVAILABLE', message: messages.MEDIA_UNAVAILABLE };
}

export const errorMessages = messages;
