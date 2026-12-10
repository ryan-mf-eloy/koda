import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Task, TaskWorkflow } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import { cn } from '@/shared/lib/cn';
import { StateGlyph } from '@/features/tasks';
import { capRows, taskState, type AgentNow } from '../lib/summary';
import { quietLink } from '../lib/styles';
import { MoreLink } from './MoreLink';
import { roleLabel } from '@/shared/lib/role-label';

export interface TeamRowProps {
  entry: AgentNow;
  /** The agent's active tasks, most pressing first. */
  tasks: Task[];
  maxTasks: number;
  workflow?: TaskWorkflow;
  /** Draw the record's mood instead of the live one (the fresh-workspace preview). */
  still?: boolean;
}

const moodText: Record<AgentNow['mood'], string> = {
  waiting: 'font-medium text-warning',
  error: 'font-medium text-danger',
  thinking: 'text-fg-secondary',
  working: 'text-fg-secondary',
  speaking: 'text-fg-secondary',
  success: 'text-success',
  idle: 'text-fg-muted',
  sleeping: 'text-fg-muted',
};

/**
 * One teammate: live mascot, name and role, what it is doing now and its state; under it, the
 * tasks it is on. The agent opens its chat, each task opens the task.
 */
export function TeamRow({ entry, tasks, maxTasks, workflow, still = false }: TeamRowProps) {
  const { t } = useTranslation('home');
  const { agent, mood, activity } = entry;
  const state = t(`agents.mood.${mood}`);
  const { shown, more } = capRows(tasks, maxTasks);

  return (
    <li className="flex flex-col">
      <Link
        to={`/chat/dm-${agent.id}`}
        className="-mx-2 flex min-w-0 items-center gap-3 rounded-md px-2 py-1.5 transition-colors duration-(--duration-fast) ease-out outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring [@media(max-height:800px)]:py-1"
      >
        <AgentAvatar agent={agent} mood={still ? mood : undefined} size="md" label={null} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="shrink-0 text-sm font-medium text-fg">{agent.name}</span>
            <span className="min-w-0 flex-1 truncate text-xs text-fg-muted">
              {roleLabel(agent.role)}
            </span>
            <span className={cn('shrink-0 text-xs', moodText[mood])}>{state}</span>
          </span>
          {activity ? (
            <span className="truncate text-xs leading-5 text-fg-secondary">{activity}</span>
          ) : null}
        </span>
      </Link>
      {shown.length ? (
        <ul aria-label={t('agents.tasksOf', { name: agent.name })} className="ml-[46px]">
          {shown.map((task, index) => {
            const taskStateNow = taskState(task, workflow);
            return (
              <li key={task.id} className="flex min-w-0 items-center gap-3">
                <Link
                  to={`/tasks/${task.id}`}
                  className={cn(
                    quietLink,
                    'flex h-6 min-w-0 items-center gap-2 text-xs text-fg-secondary',
                  )}
                >
                  <StateGlyph
                    state={taskStateNow}
                    size={12}
                    label={taskStateNow.name ?? t(`tasks.status.${task.status}`)}
                  />
                  <span className="shrink-0 font-mono text-[11px] text-fg-muted">{task.key}</span>
                  <span className="truncate">{task.title}</span>
                </Link>
                {more > 0 && index === shown.length - 1 ? (
                  <MoreLink to="/tasks" className="shrink-0 tabular">
                    {t('more', { count: more })}
                  </MoreLink>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </li>
  );
}
