import Link from 'next/link';
import { Download, FileClock, Layers } from 'lucide-react';
import { Analyzer } from '@/components/analyzer';
import { TaskList } from '@/components/task-list';
import { StatsCards } from '@/components/stats-cards';

export const dynamic = 'force-dynamic';

export default function DashboardPage() {
  return (
    <div className="space-y-8">
      <StatsCards />
      <Analyzer />
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Active downloads</h2>
          <Link href="/batch" className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-500 hover:underline dark:text-indigo-300">
            <Layers className="h-3.5 w-3.5" /> Batch queue
          </Link>
        </div>
        <TaskList variant="active" limit={10} />
      </section>
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Recent history</h2>
          <Link href="/history" className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-500 hover:underline dark:text-indigo-300">
            <FileClock className="h-3.5 w-3.5" /> View all
          </Link>
        </div>
        <TaskList variant="history" limit={5} />
      </section>
      <p className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
        <Download className="h-3.5 w-3.5" />
        Downloads are written to server storage; finished files can be saved from the Downloads page.
      </p>
    </div>
  );
}
