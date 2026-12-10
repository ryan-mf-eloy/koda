import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Agent, Task, TaskWorkflow } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import { cn } from '@/shared/lib/cn';
import { StateGlyph } from '@/features/tasks';
import { taskState } from '../lib/summary';
import { rowLink } from '../lib/styles';

export interface TaskRowProps {
  task: Task;
  agent?: Agent;
  workflow?: TaskWorkflow;
}

/** `◐ KODA-41  Pay button ignores first tap on Safari   In progress  (Rune)`. Opens the task. */
export function TaskRow({ task, agent, workflow }: TaskRowProps) {
  const { t } = useTranslation('home');
  const state = taskState(task, workflow);
  const waiting = task.status === 'needs-you';

  return (
    <Link to={`/tasks/${task.id}`} className={rowLink}>
      <StateGlyph state={state} size={14} />
      <span className="w-[58px] shrink-0 font-mono text-xs text-fg-muted">{task.key}</span>
      <span className={cn('min-w-0 flex-1 truncate text-fg', waiting && 'font-medium')}>
        {task.title}
      </span>
      <span className={cn('shrink-0 text-xs', waiting ? 'text-warning' : 'text-fg-muted')}>
        {state.name ?? t(`tasks.status.${task.status}`)}
      </span>
      {agent ? (
        <AgentAvatar
          agent={agent}
          size="xs"
          showStatus={false}
          animated={false}
          label={t('tasks.assignee', { name: agent.name })}
        />
      ) : (
        <span aria-hidden className="size-[18px] shrink-0" />
      )}
    </Link>
  );
}
