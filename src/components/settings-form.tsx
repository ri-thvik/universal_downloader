'use client';

import { useEffect, useState } from 'react';
import { Check, Loader2, Save } from 'lucide-react';
import { Button, Card, Field, Select, Switch } from '@/components/ui';
import { useTheme } from '@/components/theme-provider';
import { SupportCard } from '@/components/support-developer';
import type { AppConfig } from '@/lib/settings';

const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'हिन्दी (Hindi)' },
  { value: 'es', label: 'Español' },
  { value: 'fr', label: 'Français' },
  { value: 'de', label: 'Deutsch' },
  { value: 'pt', label: 'Português' },
  { value: 'ar', label: 'العربية' },
];

export function SettingsForm() {
  const { theme, setTheme } = useTheme();
  const [settings, setSettings] = useState<AppConfig | null>(null);
  const [limits, setLimits] = useState<{ maxConcurrent: number; maxBatchItems: number; maxFileMb: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/settings', { cache: 'no-store' })
      .then((response) => response.json())
      .then((data: { settings?: AppConfig; limits?: typeof limits }) => {
        if (data.settings) setSettings(data.settings);
        if (data.limits) setLimits(data.limits);
      })
      .catch(() => setError('Unable to load settings.'));
  }, []);

  const patch = (update: Partial<AppConfig>) => {
    setSettings((current) => (current ? { ...current, ...update } : current));
    setSaved(false);
  };

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const data = (await response.json()) as { settings?: AppConfig; error?: { message: string } };
      if (!response.ok || data.error) {
        setError(data.error?.message ?? 'Could not save settings.');
        return;
      }
      if (data.settings) setSettings(data.settings);
      setTheme(theme);
      setSaved(true);
      setTimeout(() => setSaved(false), 3500);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (!settings) {
    return (
      <Card className="flex items-center justify-center gap-3 p-10 text-sm text-slate-500 dark:text-slate-400">
        {error ? error : <Loader2 className="h-4 w-4 animate-spin" />}
        {!error ? 'Loading settings…' : null}
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <Card className="animate-fade-up p-5 sm:p-6">
        <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">Settings</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Saved in PostgreSQL and applied immediately — no restart needed.
        </p>

        <div className="mt-6 grid gap-5 sm:grid-cols-2">
          <Field label="Appearance" hint="Switch between the dark and light dashboard.">
            <Select
              value={theme}
              onChange={(value) => {
                setTheme(value === 'light' ? 'light' : 'dark');
                patch({ theme: value === 'light' ? 'light' : 'dark' });
              }}
              options={[
                { value: 'dark', label: 'Dark mode' },
                { value: 'light', label: 'Light mode' },
              ]}
            />
          </Field>
          <Field label="Default video format" hint="Preselected on the dashboard.">
            <Select
              value={settings.defaultVideoFormat}
              onChange={(value) => patch({ defaultVideoFormat: value })}
              options={['mp4', 'webm', 'mkv', 'mov', 'original'].map((value) => ({ value, label: value.toUpperCase() }))}
            />
          </Field>
          <Field label="Default audio format" hint="Used when extracting audio-only downloads.">
            <Select
              value={settings.defaultAudioFormat}
              onChange={(value) => patch({ defaultAudioFormat: value })}
              options={['mp3', 'm4a', 'aac', 'wav', 'flac', 'opus', 'ogg', 'original'].map((value) => ({
                value,
                label: value.toUpperCase(),
              }))}
            />
          </Field>
          <Field label="Preferred quality" hint="Used when a URL is queued without an explicit quality.">
            <Select
              value={settings.preferredQuality}
              onChange={(value) => patch({ preferredQuality: value })}
              options={[
                'best',
                'original',
                '2160p',
                '1440p',
                '1080p',
                '720p',
                '480p',
                '360p',
                '320kbps',
                '192kbps',
                '128kbps',
              ].map((value) => ({ value, label: value }))}
            />
          </Field>
          <Field label="Language" hint="Stored preference for the interface locale.">
            <Select value={settings.language} onChange={(value) => patch({ language: value })} options={LANGUAGES} />
          </Field>
          <Field label={`Maximum concurrent downloads (${settings.maxConcurrentDownloads})`} hint="1–6; also capped by MAX_CONCURRENT_DOWNLOADS.">
            <input
              type="number"
              min={1}
              max={6}
              value={settings.maxConcurrentDownloads}
              onChange={(event) => patch({ maxConcurrentDownloads: Number(event.target.value) })}
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-indigo-400 dark:border-white/10 dark:bg-slate-900/60 dark:text-slate-100"
            />
          </Field>
          <Field label="Bandwidth limit (kbps)" hint="0 = unlimited. Applied to yt-dlp and direct streams.">
            <input
              type="number"
              min={0}
              step={128}
              value={settings.bandwidthLimitKbps}
              onChange={(event) => patch({ bandwidthLimitKbps: Number(event.target.value) })}
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-indigo-400 dark:border-white/10 dark:bg-slate-900/60 dark:text-slate-100"
            />
          </Field>
          <Field label="Download folder" hint="Managed on the server for security; the label below is read-only.">
            <input
              readOnly
              value={settings.storageLabel}
              className="h-10 w-full cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 px-3 text-sm text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-400"
            />
          </Field>
        </div>

        <div className="mt-6 space-y-3">
          {(
            [
              ['autoClearTemp', 'Auto-clear temporary files', 'Scratch files older than 2 hours are deleted automatically.'],
              ['notifications', 'Download notifications', 'Show a toast when a download finishes or fails.'],
              ['embedMetadata', 'Preserve metadata', 'Keep titles/tags during FFmpeg conversions where supported.'],
            ] as const
          ).map(([key, label, hint]) => (
            <div key={key} className="flex items-start justify-between gap-4 rounded-xl border border-slate-200/70 p-3 dark:border-white/10">
              <div>
                <p className="text-sm font-medium text-slate-800 dark:text-slate-100">{label}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>
              </div>
              <Switch checked={Boolean(settings[key])} onChange={(value) => patch({ [key]: value } as Partial<AppConfig>)} label={label} />
            </div>
          ))}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button size="lg" onClick={() => void save()} disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : saved ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
            {saved ? 'Saved' : saving ? 'Saving…' : 'Save settings'}
          </Button>
          {limits ? (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Server caps: {limits.maxConcurrent} workers · {limits.maxBatchItems} URLs per batch · {limits.maxFileMb} MB max file size
            </span>
          ) : null}
          {error ? <span className="text-xs text-rose-500">{error}</span> : null}
        </div>
      </Card>

      <SupportCard />
    </div>
  );
}
