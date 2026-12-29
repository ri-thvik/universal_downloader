'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { PublicTask } from '@/lib/downloads/types';

/** Live download state (Server-Sent Events) plus every task action. */

export interface Toast {
  id: number;
  kind: 'success' | 'error' | 'info';
  message: string;
}

export interface SubmitPayload {
  url: string;
  formatId?: string;
  outputFormat: string;
  quality?: string;
  mediaType?: 'video' | 'audio' | 'image';
  title?: string;
  author?: string | null;
  thumbnail?: string | null;
  durationSeconds?: number | null;
  totalBytes?: number | null;
}

interface EngineInfo {
  available: boolean;
  version?: string;
  detail?: string;
  ffmpegAvailable: boolean;
  ffmpegVersion?: string;
}

interface Stats {
  total: number;
  completed: number;
  failed: number;
  active: number;
  queued: number;
  totalBytes: number;
}

interface DownloadsContextValue {
  tasks: PublicTask[];
  activeTasks: PublicTask[];
  finishedTasks: PublicTask[];
  stats: Stats;
  connected: boolean;
  engine: EngineInfo | null;
  toasts: Toast[];
  dismissToast: (id: number) => void;
  refresh: () => Promise<void>;
  submit: (payload: SubmitPayload) => Promise<PublicTask | null>;
  submitBatch: (
    urls: string[],
    outputFormat: string,
    quality?: string,
  ) => Promise<{ queued: number; failed: { url: string; message: string }[] } | null>;
  cancel: (id: string) => Promise<void>;
  pause: (id: string) => Promise<void>;
  resume: (id: string) => Promise<void>;
  retry: (id: string) => Promise<void>;
  clearHistory: () => Promise<void>;
}

const DEFAULT_STATS: Stats = { total: 0, completed: 0, failed: 0, active: 0, queued: 0, totalBytes: 0 };
const ACTIVE_STATUSES = new Set(['queued', 'downloading', 'converting']);

const DownloadsContext = createContext<DownloadsContextValue | null>(null);

export function DownloadsProvider({ children }: { children: React.ReactNode }) {
  const [tasks, setTasks] = useState<PublicTask[]>([]);
  const [stats, setStats] = useState<Stats>(DEFAULT_STATS);
  const [connected, setConnected] = useState(false);
  const [engine, setEngine] = useState<EngineInfo | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(1);
  const knownStatuses = useRef(new Map<string, string>());

  const pushToast = useCallback((kind: Toast['kind'], message: string) => {
    const id = toastId.current++;
    setToasts((current) => [...current.slice(-4), { id, kind, message }]);
    setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 6000);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/downloads?limit=150', { cache: 'no-store' });
      const data = (await response.json()) as { tasks?: PublicTask[]; stats?: Stats };
      if (data.tasks) setTasks(data.tasks);
      if (data.stats) setStats(data.stats);
    } catch {
      pushToast('error', 'Unable to reach the download service.');
    }
  }, [pushToast]);

  useEffect(() => {
    void refresh();
    let source: EventSource | null = null;
    try {
      source = new EventSource('/api/events');
      source.onopen = () => setConnected(true);
      source.onerror = () => setConnected(false);
      source.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data) as { type: string; tasks?: PublicTask[] };
          if (!payload.tasks?.length) return;
          const notifications: { kind: Toast['kind']; message: string }[] = [];
          const incoming = payload.tasks ?? [];
          setTasks((current) => {
            const map = new Map(current.map((task) => [task.id, task]));
            for (const task of incoming) {
              map.set(task.id, task);
              const previous = knownStatuses.current.get(task.id);
              if (previous && previous !== task.status) {
                if (task.status === 'completed') {
                  notifications.push({ kind: 'success', message: `Downloaded: ${task.title ?? task.fileName ?? 'file'}` });
                }
                if (task.status === 'failed') {
                  notifications.push({ kind: 'error', message: task.errorMessage ?? 'Download failed' });
                }
              }
              knownStatuses.current.set(task.id, task.status);
            }
            return [...map.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
          });
          for (const notification of notifications) pushToast(notification.kind, notification.message);
        } catch {
          // ignore malformed frames
        }
      };
    } catch {
      setConnected(false);
    }
    return () => source?.close();
  }, [pushToast, refresh]);

  useEffect(() => {
    const timer = setInterval(() => void refresh(), 15000);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    fetch('/api/platforms', { cache: 'no-store' })
      .then((response) => response.json())
      .then((data: { engine?: { available?: boolean; version?: string; detail?: string }; ffmpeg?: { available?: boolean; version?: string } }) => {
        setEngine({
          available: Boolean(data.engine?.available),
          version: data.engine?.version,
          detail: data.engine?.detail,
          ffmpegAvailable: Boolean(data.ffmpeg?.available),
          ffmpegVersion: data.ffmpeg?.version,
        });
      })
      .catch(() => setEngine(null));
  }, []);

  const request = useCallback(
    async (url: string, init?: RequestInit, successMessage?: string): Promise<unknown> => {
      try {
        const response = await fetch(url, {
          ...init,
          headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
          cache: 'no-store',
        });
        const data = (await response.json()) as { error?: { message: string } };
        if (!response.ok) {
          pushToast('error', data.error?.message ?? 'The request failed.');
          return null;
        }
        if (successMessage) pushToast('info', successMessage);
        void refresh();
        return data;
      } catch (error) {
        pushToast('error', (error as Error).message || 'Network error');
        return null;
      }
    },
    [pushToast, refresh],
  );

  const submit = useCallback(
    async (payload: SubmitPayload) => {
      const data = (await request('/api/download', {
        method: 'POST',
        body: JSON.stringify(payload),
      }, 'Added to the download queue.')) as { task?: PublicTask } | null;
      return data?.task ?? null;
    },
    [request],
  );

  const submitBatch = useCallback(
    async (urls: string[], outputFormat: string, quality?: string) => {
      const data = (await request('/api/download/batch', {
        method: 'POST',
        body: JSON.stringify({ urls, outputFormat, quality }),
      })) as { queued?: number; failed?: { url: string; message: string }[] } | null;
      if (!data) return null;
      pushToast(
        data.failed?.length ? 'error' : 'success',
        `Queued ${data.queued ?? 0} download(s)${data.failed?.length ? `, ${data.failed.length} rejected` : ''}.`,
      );
      return { queued: data.queued ?? 0, failed: data.failed ?? [] };
    },
    [pushToast, request],
  );

  const value = useMemo<DownloadsContextValue>(
    () => ({
      tasks,
      activeTasks: tasks.filter((task) => ACTIVE_STATUSES.has(task.status)),
      finishedTasks: tasks.filter((task) => !ACTIVE_STATUSES.has(task.status)),
      stats,
      connected,
      engine,
      toasts,
      dismissToast,
      refresh,
      submit,
      submitBatch,
      cancel: async (id) => void (await request(`/api/download/${id}/cancel`, { method: 'POST' }, 'Download cancelled.')),
      pause: async (id) => void (await request(`/api/download/${id}/pause`, { method: 'POST' }, 'Download paused.')),
      resume: async (id) => void (await request(`/api/download/${id}/resume`, { method: 'POST' }, 'Download resumed.')),
      retry: async (id) => void (await request(`/api/download/${id}/retry`, { method: 'POST' }, 'Download re-queued.')),
      clearHistory: async () => {
        const data = (await request('/api/downloads', { method: 'DELETE' }, 'History cleared.')) as { removed?: number } | null;
        if (data) {
          setTasks((current) => current.filter((task) => ACTIVE_STATUSES.has(task.status)));
          setStats((current) => ({ ...current, completed: 0, failed: 0 }));
        }
      },
    }),
    [connected, dismissToast, engine, refresh, request, stats, submit, submitBatch, tasks, toasts],
  );

  return <DownloadsContext.Provider value={value}>{children}</DownloadsContext.Provider>;
}

export function useDownloads(): DownloadsContextValue {
  const context = useContext(DownloadsContext);
  if (!context) throw new Error('useDownloads must be used inside DownloadsProvider');
  return context;
}
