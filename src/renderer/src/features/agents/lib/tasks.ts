import type { Task, TaskStatus } from '@/domain';

export type TaskGroupId = 'needs-you' | 'in-progress' | 'planned' | 'closed';
export const taskGroups: TaskGroupId[] = ['needs-you', 'in-progress', 'planned', 'closed'];

const groupOf: Record<TaskStatus, TaskGroupId> = {
  'needs-you': 'needs-you',
  'in-progress': 'in-progress',
  'in-review': 'in-progress',
  planned: 'planned',
  done: 'closed',
  cancelled: 'closed',
};

/** Splits an agent's tasks into the Home panel groups, newest first inside each. */
export function groupTasks(tasks: Task[], agentId: string): Record<TaskGroupId, Task[]> {
  const groups: Record<TaskGroupId, Task[]> = {
    'needs-you': [],
    'in-progress': [],
    planned: [],
    closed: [],
  };
  for (const task of tasks) {
    if (task.assigneeAgentId !== agentId) continue;
    groups[groupOf[task.status]].push(task);
  }
  for (const list of Object.values(groups))
    list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return groups;
}
