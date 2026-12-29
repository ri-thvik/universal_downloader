import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from './config';

type Level = 'debug' | 'info' | 'warn' | 'error';

const levelOrder: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const configured = (process.env.LOG_LEVEL as Level | undefined) ?? 'info';

let sink: fs.WriteStream | undefined;

/** Appends a plain-text line to media/temp/app.log; failures are swallowed. */
function fileSink(): fs.WriteStream | undefined {
  if (process.env.LOG_TO_FILE === '0') return undefined;
  try {
    if (!sink) {
      fs.mkdirSync(tempDir, { recursive: true });
      sink = fs.createWriteStream(path.join(tempDir, 'app.log'), { flags: 'a' });
    }
  } catch {
    return undefined;
  }
  return sink;
}

/** Strips secrets and collapses whitespace so logs stay single-line and safe. */
function sanitize(input: string): string {
  return input
    .replace(/\r?\n/g, ' ')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted-email]')
    .replace(/(api[_-]?key|token|password|secret)=([^&\s]+)/gi, '$1=[redacted]')
    .slice(0, 2000);
}

export const logger = {
  log(level: Level, message: string, meta?: unknown) {
    if (levelOrder[level] < levelOrder[configured]) return;
    const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${sanitize(message)}`;
    if (meta !== undefined) {
      const serialized = (() => {
        try {
          return JSON.stringify(meta);
        } catch {
          return '[unserializable meta]';
        }
      })();
      console[level === 'debug' ? 'log' : level](line, sanitize(serialized));
      fileSink()?.write(`${line} ${sanitize(serialized)}\n`);
      return;
    }
    console[level === 'debug' ? 'log' : level](line);
    fileSink()?.write(`${line}\n`);
  },
  debug(message: string, meta?: unknown) {
    this.log('debug', message, meta);
  },
  info(message: string, meta?: unknown) {
    this.log('info', message, meta);
  },
  warn(message: string, meta?: unknown) {
    this.log('warn', message, meta);
  },
  error(message: string, meta?: unknown) {
    this.log('error', message, meta);
  },
};
