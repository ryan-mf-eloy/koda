import { Plus } from 'lucide-react';
import { motion } from 'motion/react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { Agent, Task, TaskStatus } from '@/domain';
import { IconButton } from '@/design-system/primitives';
import { duration, ease } from '@/design-system/tokens';
import { cn } from '@/shared/lib/cn';
import { TaskStatusGlyph } from './TaskStatusGlyph';
import { TaskCard } from './TaskCard';
import type { DragState } from './use-board-drag';

export interface BoardColumnProps {
  status: TaskStatus;
  tasks: Task[];
  agents: Map<string, Agent>;
  drag: DragState | null;
  reduced: boolean;
  bodyRef: (element: HTMLElement | null) => void;
  onOpen: (task: Task) => void;
  onAdd: (status: TaskStatus) => void;
  onCardPointerDown: (task: Task) => (event: ReactPointerEvent<HTMLElement>) => void;
  onCardKeyDown: (task: Task) => (event: ReactKeyboardEvent<HTMLElement>) => void;
  /** Describes the keyboard moves on each card. */
  keyboardHintId: string;
}

/** One status column: header with glyph, name, count and `+`; a body that scrolls on its own. */
export function BoardColumn({
  status,
  tasks,
  agents,
  drag,
  reduced,
  bodyRef,
  onOpen,
  onAdd,
  onCardPointerDown,
  onCardKeyDown,
  keyboardHintId,
}: BoardColumnProps) {
  const { t } = useTranslation('tasks');
  const visible = drag ? tasks.filter((task) => task.id !== drag.taskId) : tasks;
  const over = drag?.overStatus === status;
  const placeholderBefore = over ? drag.beforeId : undefined;
  const count = visible.length + (over ? 1 : 0);
  const layout = reduced ? { duration: 0 } : { duration: duration.slow, ease: ease.out };
  const needsYou = status === 'needs-you';

  const placeholder = drag ? (
    <motion.div
      key="placeholder"
      data-drop-placeholder
      layout="position"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={layout}
      style={{ height: drag.height }}
      className="shrink-0 rounded-lg border border-dashed border-line-strong bg-hover"
    />
  ) : null;

  const items: ReactNode[] = [];
  for (const task of visible) {
    if (placeholderBefore === task.id) items.push(placeholder);
    items.push(
      <motion.div key={task.id} layout="position" transition={layout}>
        <TaskCard
          task={task}
          agent={task.assigneeAgentId ? agents.get(task.assigneeAgentId) : undefined}
          onOpen={() => onOpen(task)}
          onPointerDown={onCardPointerDown(task)}
          onKeyDown={onCardKeyDown(task)}
          keyboardHintId={keyboardHintId}
        />
      </motion.div>,
    );
  }
  if (over && placeholderBefore === null) items.push(placeholder);

  return (
    <section
      aria-label={t(`status.${status}`)}
      className={cn(
        'flex h-full w-[280px] shrink-0 flex-col rounded-xl transition-colors duration-(--duration-fast)',
        over ? 'bg-hover ring-1 ring-line-strong' : 'bg-transparent',
      )}
    >
      <header
        className={cn(
          'group flex h-9 shrink-0 items-center gap-2 px-2.5',
          needsYou && 'mx-1 mt-1 rounded-lg bg-warning-soft',
        )}
      >
        <TaskStatusGlyph status={status} />
        <h2 className={cn('text-sm font-medium', needsYou ? 'text-warning' : 'text-fg')}>
          {t(`status.${status}`)}
        </h2>
        <span className="text-xs text-fg-muted tabular">{count}</span>
        <span className="flex-1" />
        <IconButton
          label={t('column.add', { status: t(`status.${status}`) })}
          size="sm"
          className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
          onClick={() => onAdd(status)}
        >
          <Plus strokeWidth={1.75} />
        </IconButton>
      </header>

      <div
        ref={bodyRef}
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1.5 pt-1 pb-3"
      >
        {items}
        {visible.length === 0 && !over ? (
          <div className="flex h-20 items-center justify-center rounded-lg border border-dashed border-line text-xs text-fg-faint">
            {t('column.empty')}
          </div>
        ) : null}
      </div>
    </section>
  );
}
