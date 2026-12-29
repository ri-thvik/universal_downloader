'use client';

import { useMemo, useState } from 'react';
import { Layers, Trash2 } from 'lucide-react';
import { Button, Card, Field, Select } from '@/components/ui';
import { useDownloads } from '@/components/downloads-provider';
import { TaskList } from '@/components/task-list';
import { formatBytes } from '@/lib/format';

const CONTAINERS = [
  'original',
  'mp4',
  'webm',
  'mkv',
  'mov',
  'mp3',
  'm4a',
  'aac',
  'wav',
  'flac',
  'opus',
  'ogg',
  'jpg',
  'png',
  'webp',
];

const QUALITIES = [
  'best',
  'original',
  '2160p',
  '1440p',
  '1080p',
  '720p',
  '480p',
  '360p',
  '320kbps',
  '256kbps',
  '192kbps',
  '128kbps',
];

/** Batch submission UI: paste many URLs, one shared output format per batch. */
export function BatchPanel() {
  const { submitBatch, stats } = useDownloads();
  const [text, setText] = useState('');
  const [container, setContainer] = useState('original');
  const [quality, setQuality] = useState('best');
  const [submitting, setSubmitting] = useState(false);
  const [failures, setFailures] = useState<{ url: string; message: string }[]>([]);

  const urls = useMemo(
    () =>
      text
        .split(/[\s,;]+/)
        .map((value) => value.trim())
        .filter((value) => value.length > 4),
    [text],
  );

  const start = async () => {
    setSubmitting(true);
    const result = await submitBatch(urls, container, quality);
    setFailures(result?.failed ?? []);
    if (result?.queued) setText('');
    setSubmitting(false);
  };

  return (
    <div className="space-y-5">
      <Card className="animate-fade-up p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-500 dark:text-indigo-300">
            <Layers className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">Batch download</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              One URL per line (up to 25 per batch). Concurrency is limited server-side so remote hosts are never flooded.
            </p>
          </div>
        </div>

        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={7}
          spellCheck={false}
          placeholder={'https://youtu.be/…\nhttps://www.pinterest.com/pin/…\nhttps://example.com/file.mp4'}
          className="mt-5 w-full rounded-xl border border-slate-200 bg-white p-3 font-mono text-xs outline-none transition focus:border-indigo-400 dark:border-white/10 dark:bg-slate-900/60 dark:text-slate-100"
        />

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Output format" hint="Applied to every URL in this batch.">
            <Select value={container} onChange={setContainer} options={CONTAINERS.map((value) => ({ value, label: value.toUpperCase() }))} />
          </Field>
          <Field label="Preferred quality" hint="Falls back to the closest available quality automatically.">
            <Select value={quality} onChange={setQuality} options={QUALITIES.map((value) => ({ value, label: value }))} />
          </Field>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button size="lg" onClick={() => void start()} disabled={submitting || !urls.length}>
            {submitting ? 'Queueing…' : `Queue ${urls.length} download${urls.length === 1 ? '' : 's'}`}
          </Button>
          <Button size="lg" variant="ghost" onClick={() => setText('')} disabled={!text}>
            <Trash2 className="h-4 w-4" /> Clear list
          </Button>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {urls.length ? `${urls.length} URL(s) parsed` : 'No URLs yet'} · {stats.queued} queued · {stats.active} running
          </span>
        </div>

        {failures.length ? (
          <div className="mt-4 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300">
            <p className="font-semibold">{failures.length} URL(s) were rejected</p>
            <ul className="mt-2 space-y-1">
              {failures.map((failure) => (
                <li key={failure.url} className="truncate">
                  {failure.url} — {failure.message}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Card>

      <div>
        <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">Batch progress</h2>
        <TaskList variant="active" limit={30} />
      </div>

      <div>
        <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
          Finished this session ({formatBytes(stats.totalBytes)} stored)
        </h2>
        <TaskList variant="history" limit={10} />
      </div>
    </div>
  );
}
