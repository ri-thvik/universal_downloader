import Link from 'next/link';
import { CheckCircle2, CircleDashed, Shield } from 'lucide-react';
import { Card, Chip } from '@/components/ui';
import { SupportCard, SUPPORT_URL } from '@/components/support-developer';
import { PLATFORMS } from '@/lib/platforms';
import { app } from '@/lib/core/config';

export const dynamic = 'force-dynamic';

const DONE = [
  'URL validation, platform detection and SSRF protection',
  'Real format discovery per platform (no invented resolutions)',
  'Video, audio and image downloads with quality selection',
  'Queue with concurrency limit, pause/resume/cancel/retry',
  'Live progress over Server-Sent Events (real bytes)',
  'FFmpeg merging, audio extraction and format conversion',
  'Batch submission with per-item failure reporting',
  'PostgreSQL-backed history and settings',
  'Safe filenames, path traversal guards, size caps, rate limits',
  'Automated tests for URL, security, platform and engine logic',
];

const LIMITS = [
  'DRM-protected streams (Netflix, Prime Video, Spotify Premium, encrypted HLS) are never decrypted.',
  'Private accounts, paywalls, members-only and age-gated content are never accessed.',
  'Some platforms rate-limit or require cookies; the UI reports the limitation instead of guessing.',
  'The app downloads only what a platform publicly exposes to an anonymous or authorised user.',
  'Downloads are stored on the server that runs this app — the browser cannot open server folders directly.',
  'Only single Node/Postgres instance is supported by the built-in rate limiter; use Redis for a fleet.',
];

export default function AboutPage() {
  return (
    <div className="space-y-6">
      <Card className="animate-fade-up p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-500 dark:text-indigo-300">
            <Shield className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
              {app.name} {app.version}
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              A self-hosted download manager built with Next.js (App Router), TypeScript, Tailwind CSS, PostgreSQL +
              Drizzle, yt-dlp and FFmpeg. Every download is performed server-side with real byte-accurate progress, and
              only publicly accessible or explicitly authorised media is ever fetched.
            </p>
          </div>
        </div>
      </Card>

      <Card className="animate-fade-up p-6">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Supported platforms ({PLATFORMS.length})</h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Each entry is a real adapter in <span className="font-mono">src/lib/platforms</span>. If a site blocks access or
          offers no permitted download mechanism, the app says so instead of showing a fake button.
        </p>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {PLATFORMS.map((platform) => (
            <li key={platform.id} className="rounded-xl border border-slate-200/70 p-3 dark:border-white/10">
              <div className="flex items-center gap-2">
                <span aria-hidden>{platform.emoji}</span>
                <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">{platform.label}</span>
                <Chip className="ml-auto border-slate-200 bg-slate-100 text-[10px] dark:border-white/10 dark:bg-white/5">
                  {platform.engine === 'direct' ? 'direct http' : 'extractor'}
                </Chip>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{platform.notes}</p>
            </li>
          ))}
        </ul>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="animate-fade-up p-6">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Implemented</h2>
          <ul className="mt-3 space-y-2">
            {DONE.map((item) => (
              <li key={item} className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                {item}
              </li>
            ))}
          </ul>
        </Card>
        <Card className="animate-fade-up p-6">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Hard limitations (by design)</h2>
          <ul className="mt-3 space-y-2">
            {LIMITS.map((item) => (
              <li key={item} className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                <CircleDashed className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                {item}
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card className="animate-fade-up p-6">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Responsible use</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          Respect copyright and the terms of service of every platform. Download your own content, content licensed for
          reuse, or content the rights holder permits you to download. Do not redistribute media you do not own. This
          application intentionally does not contain, and will not add, DRM circumvention or private-content access.
        </p>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          Full API reference lives in <span className="font-mono">docs/API.md</span>; setup and troubleshooting in{' '}
          <span className="font-mono">README.md</span>. Support the project:{' '}
          <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className="font-medium text-indigo-500 hover:underline dark:text-indigo-300">
            {SUPPORT_URL}
          </a>
          {' · '}
          <Link href="/settings" className="font-medium text-indigo-500 hover:underline dark:text-indigo-300">
            settings
          </Link>
        </p>
      </Card>

      <SupportCard />
    </div>
  );
}
