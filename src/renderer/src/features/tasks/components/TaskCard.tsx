import { CircleDot, GitPullRequest, ListChecks, MessageSquare } from 'lucide-react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Agent, Task } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { subtaskProgress } from '../lib/meta';
import { AssigneeAvatar } from './AssigneeAvatar';
import { DueDate } from './DueDate';
import { LabelTags } from './LabelTags';
import { PriorityIcon } from './PriorityIcon';
import { TaskCardMenu } from './TaskCardMenu';

export interface TaskCardProps {
  task: Task;
  agent: Agent | undefined;
  onOpen: () => void;
  onPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void;
  /** Alt/⌥ + arrows: keyboard alternative to dragging. */
  onKeyDown?: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
  /** Id of the text describing those keys, for screen readers. */
  keyboardHintId?: string;
  /** Rendered as the floating copy under the pointer. */
  lifted?: boolean;
  className?: string;
}

const linkIcons = {
  'pull-request': GitPullRequest,
  conversation: MessageSquare,
  issue: CircleDot,
} as const;

/** Board card: key + priority, title, labels, then assignee, subtasks, links and due date. */
export function TaskCard({
  task,
  agent,
  onOpen,
  onPointerDown,
  onKeyDown,
  keyboardHintId,
  lifted,
  className,
}: TaskCardProps) {
  const { t } = useTranslation('tasks');
  const progress = subtaskProgress(task);
  const kinds = (['pull-request', 'conversation', 'issue'] as const).filter((kind) =>
    task.links.some((link) => link.kind === kind),
  );

  return (
    <article
      data-task-card
      data-task-id={task.id}
      onPointerDown={onPointerDown}
      className={cn(
        'group relative flex touch-none flex-col gap-2 rounded-lg border border-line bg-surface p-3 select-none',
        'transition-[border-color,background-color] duration-(--duration-fast) ease-out',
        lifted
          ? 'cursor-grabbing border-line-strong shadow-lg'
          : 'cursor-grab hover:border-line-strong',
        className,
      )}
    >
      <div className="flex h-5 items-center gap-2">
        <span className="font-mono text-2xs text-fg-muted">{task.key}</span>
        <PriorityIcon priority={task.priority} label={t(`priority.${task.priority}`)} />
        <span className="flex-1" />
        {lifted ? null : (
          <TaskCardMenu
            task={task}
            onOpen={onOpen}
            className="-mr-1.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100"
          />
        )}
      </div>

      <h3 className="line-clamp-2 text-sm leading-5 font-medium text-fg">
        <button
          type="button"
          data-card-title
          aria-describedby={keyboardHintId}
          onClick={onOpen}
          onKeyDown={onKeyDown}
          className="text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-ring"
        >
          {task.title}
        </button>
      </h3>

      <LabelTags labels={task.labels} />

      {task.status === 'needs-you' && task.waitingReason ? (
        <p className="rounded-md border border-warning-line bg-warning-soft px-2 py-1.5 text-xs text-fg-secondary">
          <span className="line-clamp-3">{task.waitingReason}</span>
        </p>
      ) : null}

      <footer className="flex h-5 items-center gap-2.5 text-xs text-fg-muted">
        <AssigneeAvatar agent={agent} size="sm" tooltip={false} ringClassName="ring-surface" />
        {progress.total > 0 ? (
          <span
            className={cn(
              'inline-flex items-center gap-1 tabular',
              progress.done === progress.total && 'text-success',
            )}
            aria-label={t('card.subtasks', progress)}
          >
            <ListChecks strokeWidth={1.75} className="size-3.5" aria-hidden />
            {progress.done}/{progress.total}
          </span>
        ) : null}
        {kinds.map((kind) => {
          const Icon = linkIcons[kind];
          return (
            <Icon
              key={kind}
              strokeWidth={1.75}
              className="size-3.5"
              role="img"
              aria-label={t(`links.${kind}`)}
            />
          );
        })}
        <span className="flex-1" />
        <DueDate task={task} />
      </footer>
    </article>
  );
}
