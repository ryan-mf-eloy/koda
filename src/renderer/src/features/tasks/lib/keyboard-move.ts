import type { Task, TaskStatus } from '@/domain';

export type MoveKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

export interface KeyboardMove {
  status: TaskStatus;
  /** Card the task lands before; null = end of the column. */
  beforeId: string | null;
  /** 1-based position in the target column after the move. */
  position: number;
  /** Cards in the target column after the move. */
  total: number;
}

export function isMoveKey(key: string): key is MoveKey {
  return key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown';
}

/**
 * Keyboard alternative to drag and drop on the board. ←/→ send the card to the end of the
 * neighbouring visible column; ↑/↓ swap it with the card above or below. `tasks` is the
 * board order (as rendered); `columns` the visible columns, left to right.
 * Returns null when the card is already at that edge.
 */
export function keyboardMove(
  tasks: Task[],
  columns: TaskStatus[],
  taskId: string,
  key: MoveKey,
): KeyboardMove | null {
  const task = tasks.find((item) => item.id === taskId);
  if (!task) return null;

  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const index = columns.indexOf(task.status);
    const target = index < 0 ? undefined : columns[index + (key === 'ArrowLeft' ? -1 : 1)];
    if (!target) return null;
    const total = tasks.filter((item) => item.status === target).length + 1;
    return { status: target, beforeId: null, position: total, total };
  }

  const column = tasks.filter((item) => item.status === task.status);
  const index = column.findIndex((item) => item.id === taskId);
  const position = index + (key === 'ArrowUp' ? -1 : 1);
  if (position < 0 || position >= column.length) return null;
  // Moving down means landing before the card two places below (or at the end).
  const beforeId = key === 'ArrowUp' ? column[index - 1]!.id : (column[index + 2]?.id ?? null);
  return { status: task.status, beforeId, position: position + 1, total: column.length };
}
