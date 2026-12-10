import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Agent, Task, TaskWorkflow } from '@/domain';
import { Button } from '@/design-system/primitives';
import { capRows, type TasksSummary } from '../lib/summary';
import { MoreLink } from './MoreLink';
import { SectionHeading } from './SectionHeading';
import { TaskRow } from './TaskRow';

export interface TasksSectionProps {
  summary: TasksSummary;
  /** Tasks that need you, are in review or in progress, in reading order. */
  active: Task[];
  agents: Agent[];
  workflow?: TaskWorkflow;
  max: number;
}

/** The work in motion: what waits on the user first, then what is in review and in progress. */
export function TasksSection({ summary, active, agents, workflow, max }: TasksSectionProps) {
  const { t } = useTranslation('home');
  const { shown, more } = capRows(active, max);
  const fresh = summary.open === 0 && summary.doneToday === 0;
  const counts = [
    summary.needsYou.length ? t('tasks.count.needsYou', { count: summary.needsYou.length }) : null,
    summary.inReview ? t('tasks.count.inReview', { count: summary.inReview }) : null,
    summary.inProgress ? t('tasks.count.inProgress', { count: summary.inProgress }) : null,
  ].filter(Boolean);

  return (
    <section aria-labelledby="home-tasks" className="flex min-w-0 flex-col gap-1">
      <SectionHeading
        id="home-tasks"
        title={t('tasks.title')}
        detail={counts.length ? counts.join(' · ') : undefined}
        to="/tasks"
        linkLabel={t('tasks.open')}
      />
      {fresh ? (
        <div className="flex flex-col items-start gap-3 py-2">
          <p className="max-w-96 text-sm text-fg-secondary">{t('tasks.empty')}</p>
          <Button asChild size="sm">
            <Link to="/tasks?new=1">{t('tasks.create')}</Link>
          </Button>
        </div>
      ) : shown.length === 0 ? (
        <p className="flex h-8 items-center text-sm text-fg-muted">{t('tasks.clear')}</p>
      ) : (
        <>
          <ul className="flex flex-col">
            {shown.map((task) => (
              <li key={task.id}>
                <TaskRow
                  task={task}
                  agent={agents.find((agent) => agent.id === task.assigneeAgentId)}
                  workflow={workflow}
                />
              </li>
            ))}
          </ul>
          {more > 0 ? <MoreLink to="/tasks">{t('more', { count: more })}</MoreLink> : null}
        </>
      )}
    </section>
  );
}
