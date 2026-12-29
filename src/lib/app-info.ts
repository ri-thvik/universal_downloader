/**
 * Client-safe application metadata.
 *
 * Deliberately separate from `src/lib/core/config.ts`, which imports Node
 * built-ins (fs/os/path) and therefore must never be reachable from the browser
 * bundle.
 */
export const APP_NAME = 'Universal Media Downloader';
export const APP_VERSION = '1.0.0';
export const SUPPORT_URL = 'https://pages.razorpay.com/steeve';
