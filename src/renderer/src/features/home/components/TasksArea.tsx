import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Agent } from '@/domain';
import { Button } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import type { TasksSummary } from '../lib/summary';
import { heroNumber } from '../lib/styles';
import { HomeArea } from './HomeArea';
import { QuietStat } from './QuietStat';
import { TaskLink } from './TaskLink';

export interface TasksAreaProps {
  summary: TasksSummary;
  agents: Agent[];
  index: number;
}

/** How many rows of waiting tasks to list; the rest is a count. */
const MAX_ROWS = 3;

/** What waits on the user first, then the rest of the board as three quiet numbers. */
export function TasksArea({ summary, agents, index }: TasksAreaProps) {
  const { t } = useTranslation('home');
  const count = summary.needsYou.length;
  const shown = summary.needsYou.slice(0, MAX_ROWS);
  const more = count - shown.length;
  const fresh = summary.open === 0 && summary.doneToday === 0;

  return (
    <HomeArea
      id="tasks"
      title={t('tasks.title')}
      to="/tasks"
      linkLabel={t('tasks.open')}
      index={index}
    >
      {fresh ? (
        <div className="flex flex-1 flex-col items-start justify-center gap-3">
          <p className="max-w-80 text-sm text-fg-secondary">{t('tasks.empty')}</p>
          <Button asChild size="sm">
            <Link to="/tasks?new=1">{t('tasks.create')}</Link>
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-1 flex-col gap-2">
            <p className="flex items-baseline gap-2">
              <span className={cn(heroNumber, count === 0 && 'text-fg-muted')}>{count}</span>
              <span className="text-sm text-fg-secondary">{t('tasks.needsYou', { count })}</span>
              {/* On short windows only two rows show (see below), so the count of the rest differs. */}
              {count > 2 ? (
                <span className="ml-auto hidden text-xs text-fg-muted [@media(max-height:800px)]:inline">
                  {t('tasks.more', { count: count - 2 })}
                </span>
              ) : null}
              {more > 0 ? (
                <span className="ml-auto text-xs text-fg-muted [@media(max-height:800px)]:hidden">
                  {t('tasks.more', { count: more })}
                </span>
              ) : null}
            </p>
            {count === 0 ? (
              <p className="text-sm text-fg-muted">{t('tasks.clear')}</p>
            ) : (
              <ul className="flex flex-col">
                {shown.map((task, row) => (
                  // The third row only shows when the window is tall enough to keep everything in view.
                  <li
                    key={task.id}
                    className={cn(row === 2 && '[@media(max-height:800px)]:hidden')}
                  >
                    <TaskLink
                      task={task}
                      agent={agents.find((agent) => agent.id === task.assigneeAgentId)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <dl className="grid grid-cols-3 gap-4 border-t border-line pt-4">
            <QuietStat label={t('tasks.inProgress')} value={summary.inProgress} />
            <QuietStat label={t('tasks.inReview')} value={summary.inReview} />
            <QuietStat label={t('tasks.doneToday')} value={summary.doneToday} />
          </dl>
        </>
      )}
    </HomeArea>
  );
}
