'use client';

import { useState } from 'react';
import {
  Ban,
  Download,
  Film,
  Image as ImageIcon,
  Music4,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { useDownloads } from '@/components/downloads-provider';
import { Button, Card, Chip, EmptyState, ProgressBar } from '@/components/ui';
import { formatBytes, formatEta, formatRelative, formatSpeed, percentLabel, statusTone } from '@/lib/format';
import type { PublicTask } from '@/lib/downloads/types';

function TypeIcon({ type }: { type: string }) {
  if (type === 'audio') return <Music4 className="h-4 w-4" />;
  if (type === 'image') return <ImageIcon className="h-4 w-4" />;
  return <Film className="h-4 w-4" />;
}

function TaskRow({ task }: { task: PublicTask }) {
  const { pause, resume, cancel, retry } = useDownloads();
  const busy = task.status === 'downloading' || task.status === 'converting' || task.status === 'queued';
  const indeterminate = busy && !task.totalBytes;

  return (
    <Card className="animate-fade-up overflow-hidden">
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          {task.thumbnail ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={task.thumbnail}
              alt=""
              className="h-14 w-24 shrink-0 rounded-lg object-cover ring-1 ring-slate-200 dark:ring-white/10"
              loading="lazy"
              onError={(event) => {
                (event.currentTarget as HTMLImageElement).style.visibility = 'hidden';
              }}
            />
          ) : (
            <span className="flex h-14 w-24 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400 dark:bg-white/5 dark:text-slate-500">
              <TypeIcon type={task.mediaType} />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100" title={task.title ?? task.sourceUrl}>
              {task.title ?? task.sourceUrl}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <Chip className={task.platformLabel ? 'border-slate-200 bg-slate-100 dark:border-white/10 dark:bg-white/5' : ''}>
                {task.platformLabel ?? task.platform}
              </Chip>
              <Chip>{task.outputFormat.toUpperCase()}</Chip>
              {task.quality ? <Chip>{task.quality}</Chip> : null}
              <Chip className={statusTone(task.status)}>{task.status}</Chip>
              <span>{formatRelative(task.createdAt)}</span>
            </div>
            {task.errorMessage ? (
              <p className="mt-2 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-600 dark:text-rose-300">
                {task.errorMessage}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-stretch gap-2 sm:w-56">
          {busy || task.status === 'paused' ? (
            <>
              <ProgressBar value={task.progress} indeterminate={Boolean(indeterminate && task.status !== 'paused')} />
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  {task.status === 'converting' ? 'Converting' : percentLabel(task.progress)} ·{' '}
                  {formatBytes(task.downloadedBytes)}
                  {task.totalBytes ? ` / ${formatBytes(task.totalBytes)}` : ''}
                </span>
                <span>
                  {formatSpeed(task.speedBps)}
                  {task.etaSeconds ? ` · ${formatEta(task.etaSeconds)} left` : ''}
                </span>
              </div>
            </>
          ) : task.status === 'completed' ? (
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              <p className="font-semibold text-emerald-600 dark:text-emerald-300">{task.fileName}</p>
              <p className="mt-0.5">{formatBytes(task.totalBytes)} · ready</p>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-1.5">
            {task.status === 'downloading' ? (
              <Button size="sm" variant="secondary" onClick={() => void pause(task.id)}>
                <Pause className="h-3.5 w-3.5" /> Pause
              </Button>
            ) : null}
            {task.status === 'paused' ? (
              <Button size="sm" variant="primary" onClick={() => void resume(task.id)}>
                <Play className="h-3.5 w-3.5" /> Resume
              </Button>
            ) : null}
            {busy ? (
              <Button size="sm" variant="danger" onClick={() => void cancel(task.id)}>
                <Ban className="h-3.5 w-3.5" /> Cancel
              </Button>
            ) : null}
            {['failed', 'cancelled', 'completed', 'paused'].includes(task.status) ? (
              <Button size="sm" variant="secondary" onClick={() => void retry(task.id)}>
                <RotateCcw className="h-3.5 w-3.5" /> Retry
              </Button>
            ) : null}
            {task.status === 'completed' ? (
              <>
                <a
                  href={`/api/download/${task.id}/file`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 px-3 text-xs font-semibold text-white shadow shadow-indigo-500/25 transition hover:from-indigo-400 hover:to-violet-400"
                >
                  <Download className="h-3.5 w-3.5" /> Save
                </a>
                <a
                  href={`/api/download/${task.id}/file?inline=1`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-600 transition hover:border-indigo-300 hover:text-indigo-600 dark:border-white/10 dark:text-slate-300"
                >
                  Open
                </a>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </Card>
  );
}

export function TaskList({
  variant = 'active',
  limit = 25,
}: {
  variant?: 'active' | 'history';
  limit?: number;
}) {
  const { activeTasks, finishedTasks, clearHistory, tasks } = useDownloads();
  const [search, setSearch] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const source = variant === 'active' ? activeTasks : finishedTasks;
  const filtered = search
    ? source.filter(
        (task) =>
          (task.title ?? '').toLowerCase().includes(search.toLowerCase()) ||
          task.sourceUrl.toLowerCase().includes(search.toLowerCase()),
      )
    : source;
  const shown = filtered.slice(0, limit);

  if (!tasks.length) {
    return (
      <EmptyState
        icon={<Download className="h-6 w-6" />}
        title="Nothing here yet"
        description="Paste a link on the dashboard and start your first download — live progress will show up here."
      />
    );
  }

  return (
    <div className="space-y-3">
      {variant === 'history' ? (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[12rem]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search title or URL"
              className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none transition focus:border-indigo-400 dark:border-white/10 dark:bg-slate-900/60 dark:text-slate-100"
            />
          </div>
          <Button
            size="md"
            variant="danger"
            onClick={() => {
              if (confirmClear) {
                void clearHistory();
                setConfirmClear(false);
              } else {
                setConfirmClear(true);
                setTimeout(() => setConfirmClear(false), 4000);
              }
            }}
          >
            <Trash2 className="h-4 w-4" />
            {confirmClear ? 'Confirm clear' : 'Clear history'}
          </Button>
        </div>
      ) : null}

      {shown.length ? (
        shown.map((task) => <TaskRow key={task.id} task={task} />)
      ) : (
        <EmptyState
          icon={<RefreshCw className="h-6 w-6" />}
          title={search ? 'No matches' : variant === 'active' ? 'Queue is empty' : 'No finished downloads'}
          description={
            search
              ? 'Try a different search term.'
              : variant === 'active'
                ? 'Queued and in-progress downloads appear here with real-time progress.'
                : 'Completed, failed and cancelled downloads are listed here.'
          }
        />
      )}
      {filtered.length > shown.length ? (
        <p className="text-center text-xs text-slate-500 dark:text-slate-400">
          Showing {shown.length} of {filtered.length}
        </p>
      ) : null}
    </div>
  );
}
