import type { Task, TaskStatus } from '@/domain';

/**
 * Moves a task to `status`, placing it right before `beforeId` (a task in that column),
 * or at the end of the column when `beforeId` is null. The array order is the board order,
 * so filtered views can pass a neighbour they can see and the move still lands correctly.
 *
 * Returns the same array when nothing changes.
 */
export function moveTask(
  tasks: Task[],
  id: string,
  status: TaskStatus,
  beforeId: string | null,
  patch: Partial<Task> = {},
): Task[] {
  const from = tasks.findIndex((task) => task.id === id);
  if (from < 0 || beforeId === id) return tasks;
  const task = tasks[from]!;
  const rest = tasks.filter((item) => item.id !== id);

  let at: number;
  const before = beforeId ? rest.findIndex((item) => item.id === beforeId) : -1;
  if (before >= 0 && rest[before]!.status === status) {
    at = before;
  } else {
    let last = -1;
    rest.forEach((item, index) => {
      if (item.status === status) last = index;
    });
    at = last >= 0 ? last + 1 : rest.length;
  }

  const unchanged = task.status === status && at === from;
  if (unchanged) return tasks;

  const moved: Task = { ...task, ...patch, status };
  return [...rest.slice(0, at), moved, ...rest.slice(at)];
}
