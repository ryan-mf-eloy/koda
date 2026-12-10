import type { Task, TaskStatus } from '@/domain';

export type TaskGroupId = 'needs-you' | 'in-progress' | 'planned' | 'closed';
export const taskGroups: TaskGroupId[] = ['needs-you', 'in-progress', 'planned', 'closed'];

const groupOf: Record<TaskStatus, TaskGroupId> = {
  backlog: 'planned',
  'needs-you': 'needs-you',
  'in-progress': 'in-progress',
  'in-review': 'in-progress',
  planned: 'planned',
  done: 'closed',
  cancelled: 'closed',
};

/**
 * Whether a task is part of an agent's work: assigned to it, or one it created, routed or
 * commented on. A lead like Nova rarely owns tasks but coordinates many of them.
 */
export function involvesAgent(task: Task, agentId: string): boolean {
  if (task.assigneeAgentId === agentId) return true;
  return task.events.some(
    (event) => event.actor.kind === 'agent' && event.actor.agentId === agentId,
  );
}

/** Splits an agent's tasks into the Home panel groups, newest first inside each. */
export function groupTasks(tasks: Task[], agentId: string): Record<TaskGroupId, Task[]> {
  const groups: Record<TaskGroupId, Task[]> = {
    'needs-you': [],
    'in-progress': [],
    planned: [],
    closed: [],
  };
  for (const task of tasks) {
    if (!involvesAgent(task, agentId)) continue;
    groups[groupOf[task.status]].push(task);
  }
  for (const list of Object.values(groups))
    list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return groups;
}
