import { useCallback, useMemo, useRef } from 'react';
import type { Agent, Task, TaskStatus } from '@/domain';
import { useReducedMotion } from '@/shared/preferences';
import { columnTasks } from '../lib/filters';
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
  const move = useTasksStore((state) => state.move);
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
    </div>
  );
}
