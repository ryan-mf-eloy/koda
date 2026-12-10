import type { Task, TaskPriority, TaskStatus } from '@/domain';

/** Columns of the board, left to right. `needs-you` only shows when it has cards. */
export const boardStatuses: TaskStatus[] = [
  'needs-you',
  'planned',
  'in-progress',
  'in-review',
  'done',
];

export const allStatuses: TaskStatus[] = [...boardStatuses, 'cancelled'];

export const closedStatuses: ReadonlySet<TaskStatus> = new Set(['done', 'cancelled']);

export const priorities: TaskPriority[] = ['urgent', 'high', 'medium', 'low', 'none'];

export const priorityRank: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
  none: 4,
};

export type TaskSource = NonNullable<Task['source']>;

export const sources: TaskSource[] = ['koda', 'github', 'gitlab', 'linear', 'jira'];

/** Stable hue (OKLCH degrees) per label so the same label always gets the same dot. */
export function labelHue(label: string): number {
  let hash = 0;
  for (const char of label) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const palette = [25, 55, 85, 155, 190, 245, 275, 300, 350];
  return palette[hash % palette.length]!;
}

/** Completed / total subtasks. */
export function subtaskProgress(task: Pick<Task, 'subtasks'>): { done: number; total: number } {
  return {
    done: task.subtasks.filter((subtask) => subtask.done).length,
    total: task.subtasks.length,
  };
}

/** True when the task has a due date in the past and is still open. */
export function isOverdue(task: Pick<Task, 'dueAt' | 'status'>, now: Date = new Date()): boolean {
  if (!task.dueAt || closedStatuses.has(task.status)) return false;
  return new Date(task.dueAt).getTime() < now.getTime();
}

/** Next free `KODA-<n>` key. */
export function nextTaskKey(tasks: Pick<Task, 'key'>[]): string {
  const max = tasks.reduce((highest, task) => {
    const n = Number(task.key.split('-')[1]);
    return Number.isFinite(n) ? Math.max(highest, n) : highest;
  }, 0);
  return `KODA-${max + 1}`;
}

/**
 * Who Nova hands a task to when the user picks "Let Nova decide": the agent whose speciality
 * matches the first recognised label, otherwise Rune (the builder).
 */
export function pickAssignee(labels: string[]): string {
  const bySpeciality: Record<string, string> = {
    design: 'pixel',
    docs: 'sage',
    launch: 'sage',
    ci: 'bolt',
    infra: 'bolt',
    research: 'echo',
    review: 'juno',
  };
  for (const label of labels) {
    const agent = bySpeciality[label.toLowerCase()];
    if (agent) return agent;
  }
  return 'rune';
}

/**
 * Activity entries created in the app are stored as codes and rendered in the current language;
 * entries that came with the data are free text.
 */
export const eventCode = {
  created: '::created',
  status: (status: TaskStatus) => `::status:${status}`,
  assigned: (agentId: string) => `::assigned:${agentId}`,
  priority: (priority: TaskPriority) => `::priority:${priority}`,
} as const;

export type ParsedEvent =
  | { kind: 'text'; text: string }
  | { kind: 'created' }
  | { kind: 'status'; status: TaskStatus }
  | { kind: 'assigned'; agentId: string }
  | { kind: 'priority'; priority: TaskPriority };

export function parseEvent(text: string): ParsedEvent {
  if (!text.startsWith('::')) return { kind: 'text', text };
  const body = text.slice(2);
  const split = body.indexOf(':');
  const kind = split < 0 ? body : body.slice(0, split);
  const value = split < 0 ? '' : body.slice(split + 1);
  if (kind === 'created') return { kind: 'created' };
  if (kind === 'status') return { kind: 'status', status: value as TaskStatus };
  if (kind === 'assigned') return { kind: 'assigned', agentId: value };
  if (kind === 'priority') return { kind: 'priority', priority: value as TaskPriority };
  return { kind: 'text', text };
}
