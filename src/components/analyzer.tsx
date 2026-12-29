'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ClipboardPaste,
  Download as DownloadIcon,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  Music4,
  Search,
  Sparkles,
} from 'lucide-react';
import { Button, Card, Chip, Field, Select } from '@/components/ui';
import { useDownloads } from '@/components/downloads-provider';
import { formatBytes, formatDuration } from '@/lib/format';
import type { AnalyzeResponse, AnalyzeResponseMediaFormat } from '@/lib/downloads/types';

const VIDEO_CONTAINERS = ['original', 'mp4', 'webm', 'mkv', 'mov'];
const AUDIO_CONTAINERS = ['original', 'mp3', 'm4a', 'aac', 'wav', 'flac', 'opus', 'ogg'];
const IMAGE_CONTAINERS = ['original', 'jpg', 'png', 'webp'];

const VIDEO_QUALITIES = ['best', '2160p', '1440p', '1080p', '720p', '480p', '360p', 'original'];
const AUDIO_QUALITIES = ['best', '320kbps', '256kbps', '192kbps', '128kbps', 'original'];
const IMAGE_QUALITIES = ['original'];

type Kind = 'video' | 'audio' | 'image';

function groupFormats(formats: AnalyzeResponseMediaFormat[]) {
  return {
    video: formats.filter((format) => format.kind === 'video'),
    audio: formats.filter((format) => format.kind === 'audio'),
    image: formats.filter((format) => format.kind === 'image'),
  };
}

function pickFormat(list: AnalyzeResponseMediaFormat[], preset: string): string | undefined {
  if (!list.length) return undefined;
  if (preset === 'best' || preset === 'original') return list[0].id;
  if (preset.endsWith('p')) {
    const target = Number(preset.replace('p', ''));
    return list.find((format) => (format.height ?? 0) <= target)?.id ?? list[list.length - 1].id;
  }
  if (preset.endsWith('kbps')) {
    const target = Number(preset.replace('kbps', ''));
    return list.find((format) => (format.abr ?? 0) <= target)?.id ?? list[list.length - 1].id;
  }
  return list[0].id;
}

export function Analyzer() {
  const { submit } = useDownloads();
  const [url, setUrl] = useState('');
  const [detection, setDetection] = useState<{ platformLabel: string; platform: string; supported: boolean; notes: string } | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>('video');
  const [formatId, setFormatId] = useState<string | undefined>(undefined);
  const [container, setContainer] = useState('original');
  const [quality, setQuality] = useState('best');
  const inputRef = useRef<HTMLInputElement>(null);

  // Live platform detection while the user types or pastes.
  useEffect(() => {
    const value = url.trim();
    if (!value) {
      setDetection(null);
      return;
    }
    const timer = setTimeout(() => {
      fetch(`/api/analyze?url=${encodeURIComponent(value)}`, { cache: 'no-store' })
        .then((response) => response.json())
        .then((data: { platform?: string; platformLabel?: string; supported?: boolean; notes?: string }) => {
          setDetection(
            data.platform
              ? {
                  platform: data.platform,
                  platformLabel: data.platformLabel ?? data.platform,
                  supported: Boolean(data.supported),
                  notes: data.notes ?? '',
                }
              : null,
          );
        })
        .catch(() => setDetection(null));
    }, 380);
    return () => clearTimeout(timer);
  }, [url]);

  const groups = useMemo(() => groupFormats(result?.formats ?? []), [result]);
  const availableKinds = useMemo(
    () => (['video', 'audio', 'image'] as Kind[]).filter((value) => groups[value].length > 0),
    [groups],
  );

  const qualityOptions = useMemo(() => {
    const list = kind === 'video' ? VIDEO_QUALITIES : kind === 'audio' ? AUDIO_QUALITIES : IMAGE_QUALITIES;
    // Never advertise a quality the platform does not actually provide.
    return list.filter((preset) => {
      if (preset === 'best' || preset === 'original') return true;
      if (preset.endsWith('p')) return groups.video.some((format) => (format.height ?? 0) <= Number(preset.replace('p', '')));
      if (preset.endsWith('kbps')) return groups.audio.some((format) => (format.abr ?? 0) <= Number(preset.replace('kbps', '')));
      return true;
    });
  }, [groups, kind]);

  const containerOptions = (kind === 'video' ? VIDEO_CONTAINERS : kind === 'audio' ? AUDIO_CONTAINERS : IMAGE_CONTAINERS).map(
    (value) => ({ value, label: value === 'original' ? 'Original container (no re-encode)' : value.toUpperCase() }),
  );

  const analyze = useCallback(
    async (target?: string) => {
      const value = (target ?? url).trim();
      if (!value) {
        setError('Paste a media URL first.');
        return;
      }
      setAnalyzing(true);
      setError(null);
      setResult(null);
      try {
        const response = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ url: value }),
        });
        const data = (await response.json()) as AnalyzeResponse & { error?: { message: string } };
        if (!response.ok || data.error) {
          setError(data.error?.message ?? 'Unable to analyze this URL.');
          return;
        }
        setResult(data);
        const nextGroups = groupFormats(data.formats);
        const first = (['video', 'audio', 'image'] as Kind[]).find((value) => nextGroups[value].length) ?? 'video';
        setKind(first);
        setQuality(first === 'image' ? 'original' : 'best');
        setFormatId(pickFormat(nextGroups[first], first === 'image' ? 'original' : 'best'));
        setContainer('original');
      } catch (caught) {
        setError((caught as Error).message || 'Network error while analyzing.');
      } finally {
        setAnalyzing(false);
      }
    },
    [url],
  );

  const paste = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setUrl(text.trim());
        inputRef.current?.focus();
      }
    } catch {
      setError('Clipboard access was blocked by the browser — paste manually with Ctrl/Cmd+V.');
      inputRef.current?.focus();
    }
  }, []);

  const selectedFormat = useMemo(() => result?.formats.find((format) => format.id === formatId), [result, formatId]);

  const startDownload = useCallback(async () => {
    if (!result) return;
    await submit({
      url: result.sourceUrl,
      formatId,
      outputFormat: container,
      quality,
      mediaType: kind,
      title: result.title,
      author: result.author,
      thumbnail: result.thumbnail,
      durationSeconds: result.durationSeconds,
      totalBytes: selectedFormat?.sizeBytes ?? selectedFormat?.estimatedBytes ?? null,
    });
  }, [container, formatId, kind, quality, result, selectedFormat, submit]);

  const switchKind = useCallback(
    (value: Kind) => {
      setKind(value);
      const preset = value === 'image' ? 'original' : 'best';
      setQuality(preset);
      setFormatId(pickFormat(groups[value], preset));
    },
    [groups],
  );

  return (
    <div className="space-y-5">
      <Card className="animate-fade-up p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-500 dark:text-indigo-300">
            <Link2 className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">Paste a media link</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              The platform is detected automatically — only formats the platform really exposes are shown.
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <input
              ref={inputRef}
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void analyze();
              }}
              placeholder="https://www.youtube.com/watch?v=… or any supported link"
              spellCheck={false}
              inputMode="url"
              className="h-12 w-full rounded-xl border border-slate-200 bg-white px-4 pr-28 text-sm outline-none transition focus:border-indigo-400 dark:border-white/10 dark:bg-slate-900/60 dark:text-slate-100"
            />
            <div className="absolute right-2 top-2">
              <Button size="sm" variant="secondary" onClick={() => void paste()}>
                <ClipboardPaste className="h-3.5 w-3.5" /> Paste
              </Button>
            </div>
          </div>
          <Button size="lg" onClick={() => void analyze()} disabled={analyzing || !url.trim()} className="sm:w-40">
            {analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            {analyzing ? 'Analyzing' : 'Analyze'}
          </Button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          {detection ? (
            <Chip
              className={
                detection.supported
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300'
              }
            >
              <Sparkles className="h-3 w-3" />
              {detection.supported ? `${detection.platformLabel} detected` : `${detection.platformLabel} — not supported`}
            </Chip>
          ) : (
            <span className="text-slate-500 dark:text-slate-400">
              YouTube · Shorts · Instagram · Reels · Pinterest · X · Facebook · Reddit · TikTok · Vimeo · Dailymotion · Twitch ·
              SoundCloud · direct media links
            </span>
          )}
        </div>

        {error ? (
          <p className="mt-4 flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2.5 text-sm text-rose-600 dark:text-rose-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </p>
        ) : null}
      </Card>

      {result ? (
        <Card className="animate-fade-up overflow-hidden">
          <div className="flex flex-col gap-5 p-5 sm:flex-row sm:p-6">
            {result.thumbnail ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={result.thumbnail}
                alt={result.title}
                className="h-40 w-full max-w-xs rounded-xl object-cover ring-1 ring-slate-200 sm:w-56 dark:ring-white/10"
              />
            ) : null}
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold leading-snug text-slate-900 dark:text-white">{result.title}</h2>
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                <Chip className="border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300">{result.platformLabel}</Chip>
                {result.author ? <Chip>{result.author}</Chip> : null}
                {result.durationSeconds ? <Chip>{formatDuration(result.durationSeconds)}</Chip> : null}
                <Chip>{result.mediaType}</Chip>
                <Chip>engine: {result.engine}</Chip>
              </div>
              {result.warnings.length ? (
                <ul className="mt-3 space-y-1.5">
                  {result.warnings.map((warning) => (
                    <li key={warning} className="flex items-start gap-2 text-xs text-amber-600 dark:text-amber-300">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      {warning}
                    </li>
                  ))}
                </ul>
              ) : null}
              {!result.formats.length ? (
                <p className="mt-3 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-200">
                  This platform did not expose a permitted download mechanism for that item, so nothing is offered rather than
                  a button that silently fails. See About &amp; limitations.
                </p>
              ) : null}
            </div>
          </div>

          {availableKinds.length > 1 ? (
            <div className="flex gap-2 border-t border-slate-200/70 px-5 py-3 sm:px-6 dark:border-white/10">
              {availableKinds.map((value) => (
                <Button key={value} size="sm" variant={kind === value ? 'primary' : 'ghost'} onClick={() => switchKind(value)}>
                  {value === 'video' ? <Film className="h-3.5 w-3.5" /> : value === 'audio' ? <Music4 className="h-3.5 w-3.5" /> : <ImageIcon className="h-3.5 w-3.5" />}
                  {value}
                </Button>
              ))}
            </div>
          ) : null}

          {result.formats.length ? (
            <div className="grid gap-5 border-t border-slate-200/70 p-5 sm:grid-cols-2 sm:p-6 dark:border-white/10">
              <Field label="Quality" hint="Only resolutions and bit rates the platform exposes are selectable.">
                <Select
                  value={quality}
                  onChange={(preset) => {
                    setQuality(preset);
                    setFormatId(pickFormat(groups[kind], preset));
                  }}
                  options={qualityOptions.map((preset) => ({
                    value: preset,
                    label: preset === 'best' ? 'Best available' : preset === 'original' ? 'Original quality' : preset,
                  }))}
                />
              </Field>
              <Field label="Output format" hint="Original keeps the source container without re-encoding.">
                <Select value={container} onChange={setContainer} options={containerOptions} />
              </Field>

              <div className="sm:col-span-2">
                <p className="mb-2 text-sm font-medium text-slate-700 dark:text-slate-200">Available formats</p>
                <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                  {groups[kind].map((format) => (
                    <button
                      key={`${format.id}-${format.container}`}
                      type="button"
                      onClick={() => setFormatId(format.id)}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left text-xs transition ${
                        formatId === format.id
                          ? 'border-indigo-400 bg-indigo-500/10 text-indigo-700 dark:text-indigo-200'
                          : 'border-slate-200 hover:border-indigo-300 dark:border-white/10 dark:hover:border-indigo-400/40'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="font-semibold">{format.label}</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {format.container.toUpperCase()}
                          {format.hasAudio ? ' · audio' : format.kind === 'video' ? ' · video only' : ''}
                          {format.needsMerge ? ' · merge' : ''}
                        </span>
                        {format.note ? <span className="truncate text-slate-400">({format.note})</span> : null}
                      </span>
                      <span className="shrink-0 text-slate-500 dark:text-slate-400">
                        {formatBytes(format.sizeBytes ?? format.estimatedBytes)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                <Button size="lg" onClick={() => void startDownload()}>
                  <DownloadIcon className="h-4 w-4" />
                  Download {quality === 'best' ? 'best available' : quality} {container === 'original' ? '' : container.toUpperCase()}
                </Button>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Estimated size: {formatBytes(selectedFormat?.sizeBytes ?? selectedFormat?.estimatedBytes)} — progress is measured
                  from real bytes written to disk.
                </span>
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}

      {result?.entries?.length ? (
        <Card className="animate-fade-up p-5 sm:p-6">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Collection items ({result.entries.length})</h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Analyze an item individually to pick its format, or queue them all from the Batch page.
          </p>
          <ul className="mt-4 divide-y divide-slate-200/70 dark:divide-white/10">
            {result.entries.map((entry) => (
              <li key={entry.id} className="flex items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1 truncate text-sm text-slate-700 dark:text-slate-200">{entry.title}</span>
                {entry.durationSeconds ? <Chip>{formatDuration(entry.durationSeconds)}</Chip> : null}
                <Button size="sm" variant="secondary" onClick={() => void analyze(entry.url)}>
                  Analyze
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
