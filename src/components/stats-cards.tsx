'use client';

import { Activity, CheckCircle2, Clock, Database, XCircle } from 'lucide-react';
import { useDownloads } from '@/components/downloads-provider';
import { StatCard } from '@/components/ui';
import { formatBytes } from '@/lib/format';

/** Live aggregate counters (driven by /api/downloads stats + SSE updates). */
export function StatsCards() {
  const { stats, connected } = useDownloads();
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
      <StatCard label="Active" value={String(stats.active)} hint={connected ? 'live' : 'reconnecting'} />
      <StatCard label="Queued" value={String(stats.queued)} hint="waiting for a worker" />
      <StatCard label="Completed" value={String(stats.completed)} hint="ready to save" />
      <StatCard label="Failed" value={String(stats.failed)} hint="retry available" />
      <StatCard label="Stored" value={formatBytes(stats.totalBytes)} hint="downloaded bytes" />
    </div>
  );
}

export { Activity, CheckCircle2, Clock, Database, XCircle };
