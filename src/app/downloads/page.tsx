import { Download } from 'lucide-react';
import { StatsCards } from '@/components/stats-cards';
import { TaskList } from '@/components/task-list';

export const dynamic = 'force-dynamic';

export default function DownloadsPage() {
  return (
    <div className="space-y-8">
      <StatsCards />
      <section>
        <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">Queue &amp; active downloads</h2>
        <TaskList variant="active" limit={40} />
      </section>
      <section>
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <Download className="h-4 w-4" /> Finished files
        </h2>
        <TaskList variant="history" limit={40} />
      </section>
    </div>
  );
}
