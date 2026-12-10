import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { Agent, Task, TaskStatus } from '@/domain';
import { useReducedMotion } from '@/shared/preferences';
import { columnTasks } from '../lib/filters';
import { isMoveKey, keyboardMove } from '../lib/keyboard-move';
import { boardStatuses } from '../lib/meta';
import { useTasksStore } from '../store/tasks-store';
import { BoardColumn } from './BoardColumn';
import { DragOverlay } from './DragOverlay';
import { useBoardDrag } from './use-board-drag';

export interface TaskBoardProps {
  tasks: Task[];
  agents: Map<string, Agent>;
  showClosed: boolean;
  onOpen: (task: Task) => void;
  onAdd: (status: TaskStatus) => void;
}

/** Status columns side by side; the board scrolls horizontally, each column vertically. */
export function TaskBoard({ tasks, agents, showClosed, onOpen, onAdd }: TaskBoardProps) {
  const { t } = useTranslation('tasks');
  const move = useTasksStore((state) => state.move);
  const hintId = useId();
  const [announcement, setAnnouncement] = useState('');
  const refocus = useRef<string | null>(null);
  const reduced = useReducedMotion();
  const scroller = useRef<HTMLDivElement>(null);
  const { drag, x, y, registerColumn, startPointer, consumeClick } = useBoardDrag(
    scroller,
    move,
    reduced,
  );

  const statuses = useMemo(() => {
    const list = boardStatuses.filter(
      (status) => status !== 'needs-you' || tasks.some((task) => task.status === 'needs-you'),
    );
    return showClosed ? [...list, 'cancelled' as const] : list;
  }, [tasks, showClosed]);

  const open = useCallback(
    (task: Task) => {
      if (!consumeClick()) onOpen(task);
    },
    [consumeClick, onOpen],
  );

  // Alt/⌥ + arrows move the focused card; focus follows it into its new column.
  const onCardKeyDown = useCallback(
    (task: Task) => (event: ReactKeyboardEvent<HTMLElement>) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (!isMoveKey(event.key) || drag) return;
      event.preventDefault();
      const next = keyboardMove(tasks, statuses, task.id, event.key);
      if (!next) return;
      refocus.current = task.id;
      move(task.id, next.status, next.beforeId);
      const status = t(`status.${next.status}`);
      setAnnouncement(
        next.status === task.status
          ? t('board.reordered', { key: task.key, position: next.position, total: next.total })
          : t('board.moved', { key: task.key, status, position: next.position, total: next.total }),
      );
    },
    [drag, move, statuses, t, tasks],
  );

  useEffect(() => {
    const id = refocus.current;
    if (!id) return;
    refocus.current = null;
    const title = scroller.current?.querySelector<HTMLElement>(
      `[data-task-id="${id}"] [data-card-title]`,
    );
    title?.focus({ preventScroll: true });
    title?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tasks]);

  const dragged = drag ? tasks.find((task) => task.id === drag.taskId) : undefined;

  return (
    <div
      ref={scroller}
      className="flex h-full min-h-0 gap-2 overflow-x-auto overflow-y-hidden px-4 pt-3 pb-2"
    >
      {statuses.map((status) => (
        <BoardColumn
          key={status}
          status={status}
          tasks={columnTasks(tasks, status)}
          agents={agents}
          drag={drag}
          reduced={reduced}
          bodyRef={registerColumn(status)}
          onOpen={open}
          onAdd={onAdd}
          onCardPointerDown={(task) => startPointer(task.id, task.status)}
          onCardKeyDown={onCardKeyDown}
          keyboardHintId={hintId}
        />
      ))}
      {drag && dragged ? (
        <DragOverlay
          drag={drag}
          task={dragged}
          agent={dragged.assigneeAgentId ? agents.get(dragged.assigneeAgentId) : undefined}
          x={x}
          y={y}
          reduced={reduced}
        />
      ) : null}
      <p id={hintId} className="sr-only">
        {t('board.keyboardHint')}
      </p>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
