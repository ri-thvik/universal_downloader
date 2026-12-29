import { TaskList } from '@/components/task-list';

export const dynamic = 'force-dynamic';

export default function HistoryPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">Download history</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Completed, failed and cancelled tasks with retry actions. Search, clear or re-run anything.
        </p>
      </div>
      <TaskList variant="history" limit={60} />
    </div>
  );
}
