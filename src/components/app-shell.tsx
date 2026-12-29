'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileClock,
  Info,
  Layers,
  LayoutDashboard,
  Menu,
  Rocket,
  Settings,
  Shield,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { DownloadsProvider, useDownloads } from '@/components/downloads-provider';
import { ThemeToggle } from '@/components/theme-provider';
import { SupportLink } from '@/components/support-developer';
import { NavLink } from '@/components/ui';
import { APP_NAME, APP_VERSION } from '@/lib/app-info';

const NAV = [
  { href: '/', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
  { href: '/batch', label: 'Batch', icon: <Layers className="h-4 w-4" /> },
  { href: '/downloads', label: 'Downloads', icon: <Download className="h-4 w-4" /> },
  { href: '/history', label: 'History', icon: <FileClock className="h-4 w-4" /> },
  { href: '/settings', label: 'Settings', icon: <Settings className="h-4 w-4" /> },
  { href: '/about', label: 'About & limits', icon: <Shield className="h-4 w-4" /> },
];

function Toasts() {
  const { toasts, dismissToast } = useDownloads();
  if (!toasts.length) return null;
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(92vw,26rem)] flex-col gap-2">
      {toasts.map((toast) => (
        <button
          key={toast.id}
          onClick={() => dismissToast(toast.id)}
          className={`pointer-events-auto animate-fade-up rounded-xl border px-4 py-3 text-left text-sm shadow-lg backdrop-blur ${
            toast.kind === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200'
              : toast.kind === 'error'
                ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-200'
                : 'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-200'
          }`}
        >
          <span className="flex items-start gap-2">
            {toast.kind === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : toast.kind === 'error' ? (
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span className="flex-1">{toast.message}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

function EngineBanner() {
  const { engine } = useDownloads();
  if (!engine) return null;
  if (!engine.available) {
    return (
      <div className="mb-5 flex items-start gap-3 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4 text-sm text-amber-700 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-semibold">Media extraction engine unavailable</p>
          <p className="mt-1 text-xs leading-relaxed">
            Platform analysis and downloads need <span className="font-mono">yt-dlp</span> plus{' '}
            <span className="font-mono">ffmpeg</span>. Install them (README → FFmpeg installation) and restart the app.
            Direct media links keep working in the meantime.
          </p>
        </div>
      </div>
    );
  }
  if (!engine.ffmpegAvailable) {
    return (
      <div className="mb-5 flex items-start gap-3 rounded-2xl border border-sky-400/40 bg-sky-400/10 p-4 text-sm text-sky-700 dark:text-sky-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-semibold">FFmpeg not detected</p>
          <p className="mt-1 text-xs leading-relaxed">
            Streams can still be downloaded, but merging separate video/audio tracks, audio extraction and format
            conversion are disabled. Install FFmpeg to unlock those options.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-200">
      <CheckCircle2 className="h-4 w-4" />
      <span>
        Engine ready · yt-dlp {engine.version ?? 'installed'} · FFmpeg {engine.ffmpegVersion ?? 'installed'}
      </span>
      <span className="ml-auto text-emerald-600/80 dark:text-emerald-300/70">Public and authorised media only — DRM is never bypassed.</span>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { activeTasks, connected, stats } = useDownloads();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => setMenuOpen(false), [pathname]);

  const nav = (
    <nav className="flex flex-col gap-1">
      {NAV.map((item) => (
        <NavLink
          key={item.href}
          href={item.href}
          icon={item.icon}
          label={item.label}
          active={pathname === item.href}
          badge={item.href === '/downloads' && activeTasks.length ? activeTasks.length : undefined}
        />
      ))}
    </nav>
  );

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[1500px]">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-200/70 px-4 py-6 dark:border-white/10 lg:flex">
        <Link href="/" className="mb-7 flex items-center gap-3 px-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30">
            <Rocket className="h-5 w-5" />
          </span>
          <span>
            <span className="block text-sm font-semibold leading-tight text-slate-900 dark:text-white">Universal</span>
            <span className="block text-sm font-semibold leading-tight text-slate-900 dark:text-white">Media Downloader</span>
            <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">v{APP_VERSION}</span>
          </span>
        </Link>
        {nav}
        <div className="mt-auto space-y-3 px-1 pt-6">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span
              className={`h-2 w-2 rounded-full ${connected ? 'animate-pulse-ring bg-emerald-500' : 'bg-slate-400'}`}
              title={connected ? 'Live progress stream connected' : 'Reconnecting to progress stream'}
            />
            {connected ? 'Live progress connected' : 'Reconnecting…'}
          </div>
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{stats.completed} completed</span>
            <ThemeToggle />
          </div>
          <SupportLink />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200/70 bg-white/70 px-4 py-3 backdrop-blur lg:hidden dark:border-white/10 dark:bg-slate-950/70">
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label="Toggle navigation"
            className="rounded-xl border border-slate-200 p-2 text-slate-600 dark:border-white/10 dark:text-slate-300"
          >
            {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <Link href="/" className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white">
              <Rocket className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold text-slate-900 dark:text-white">Media Downloader</span>
          </Link>
          <span className="ml-auto flex items-center gap-2">
            <ThemeToggle />
          </span>
        </header>

        {menuOpen ? (
          <div className="animate-fade-up border-b border-slate-200/70 bg-white/80 px-4 py-4 lg:hidden dark:border-white/10 dark:bg-slate-950/80">
            {nav}
            <div className="mt-3 flex items-center justify-between">
              <SupportLink />
              <span className="text-xs text-slate-500 dark:text-slate-400">{stats.completed} completed</span>
            </div>
          </div>
        ) : null}

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-10">
          <div className="mx-auto w-full max-w-5xl">
            <EngineBanner />
            {children}
          </div>
        </main>

        <footer className="border-t border-slate-200/70 px-4 py-5 text-xs text-slate-500 sm:px-6 dark:border-white/10 dark:text-slate-400">
          <div className="mx-auto flex w-full max-w-5xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
              {APP_NAME} v{APP_VERSION} — use responsibly: download only media you are permitted to download.
            </p>
            <div className="flex items-center gap-4">
              <Link href="/about" className="hover:text-slate-700 dark:hover:text-slate-200">
                Legal & limitations
              </Link>
              <SupportLink label="Support developer" />
            </div>
          </div>
        </footer>
      </div>
      <Toasts />
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <DownloadsProvider>
      <Shell>{children}</Shell>
    </DownloadsProvider>
  );
}
