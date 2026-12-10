import { useTranslation } from 'react-i18next';
import type { Agent, Task } from '@/domain';
import { formatRelative } from '@/shared/lib/format';
import { cn } from '@/shared/lib/cn';
import { AssigneeAvatar } from './AssigneeAvatar';
import { LabelTags } from './LabelTags';
import { PriorityIcon } from './PriorityIcon';
import { TaskStatusGlyph } from './TaskStatusGlyph';

export interface TaskListRowProps {
  task: Task;
  agent: Agent | undefined;
  selected: boolean;
  onOpen: () => void;
  /** "Needs you" pill after the title; redundant when rows are grouped by status. */
  statusBadge?: boolean;
}

/** Grid used by the list header and rows, so columns line up. */
export const listGrid =
  'grid grid-cols-[16px_64px_minmax(0,1fr)_24px_16px_40px] items-center gap-3 @2xl:grid-cols-[16px_64px_minmax(0,1fr)_120px_88px_48px] @4xl:grid-cols-[16px_64px_minmax(0,1fr)_minmax(0,180px)_120px_88px_48px]';

/** 36px row: status, key, title, labels, assignee, priority, updated. Narrow lists keep only the icons. */
export function TaskListRow({
  task,
  agent,
  selected,
  onOpen,
  statusBadge = true,
}: TaskListRowProps) {
  const { t, i18n } = useTranslation('tasks');
  return (
    <button
      type="button"
      onClick={onOpen}
      data-task-id={task.id}
      aria-current={selected ? 'true' : undefined}
      className={cn(
        listGrid,
        'h-9 w-full rounded-md px-3 text-left text-sm outline-none',
        'transition-colors duration-(--duration-fast) hover:bg-hover focus-visible:bg-hover',
        'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
        selected && 'bg-selected',
        task.status === 'cancelled' && 'text-fg-muted',
      )}
    >
      <TaskStatusGlyph status={task.status} label={t(`status.${task.status}`)} />
      <span className="truncate font-mono text-xs text-fg-muted">{task.key}</span>
      <span className="flex min-w-0 items-center gap-2">
        <span
          className={cn(
            'truncate',
            task.status === 'cancelled' ? 'line-through decoration-fg-faint' : 'text-fg',
          )}
        >
          {task.title}
        </span>
        {task.status === 'needs-you' && statusBadge ? (
          <span className="shrink-0 rounded-sm bg-warning-soft px-1.5 text-2xs font-medium text-warning">
            {t('status.needs-you')}
          </span>
        ) : null}
      </span>
      <LabelTags
        labels={task.labels}
        max={2}
        className="hidden flex-nowrap overflow-hidden @4xl:flex"
      />
      <span className="flex min-w-0 items-center gap-1.5 text-xs text-fg-secondary">
        <AssigneeAvatar agent={agent} size="sm" tooltip={false} ringClassName="ring-canvas" />
        <span className="sr-only truncate @2xl:not-sr-only @2xl:whitespace-nowrap">
          {agent?.name ?? t('unassigned')}
        </span>
      </span>
      <span className="flex items-center gap-1.5 text-xs text-fg-secondary">
        <PriorityIcon priority={task.priority} />
        <span className="sr-only truncate @2xl:not-sr-only @2xl:whitespace-nowrap">
          {t(`priority.${task.priority}`)}
        </span>
      </span>
      <span className="text-right text-xs text-fg-muted tabular">
        {formatRelative(task.updatedAt, new Date(), i18n.language)}
      </span>
    </button>
  );
}
