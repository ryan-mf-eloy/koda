import { eventCode } from '@/services/views/tasks';
import type { Task, TaskLabel, TaskPriority, TaskStatus, WorkflowState } from '@/domain';
import { categories, closedCategories, findLabel, stateOf } from './workflow';

/** Kinds that count as closed work (hidden unless "Show closed" is on). */
export const closedStatuses: ReadonlySet<TaskStatus> = closedCategories;

/**
 * One unnamed state per kind (`id` = kind). Used when the team's workflow has not loaded yet,
 * so a task that only carries its kind still resolves to a state.
 */
export const builtinStates: WorkflowState[] = categories.map((category) => ({
  id: category,
  category,
  hue: null,
}));

/** The team's states, or the built-in ones while the workflow is empty. */
export function statesOrBuiltin(states: WorkflowState[]): WorkflowState[] {
  return states.length > 0 ? states : builtinStates;
}

/** Id of the state a task sits in (its board column). */
export function stateIdOf(
  task: Pick<Task, 'status' | 'stateId'>,
  states: WorkflowState[] = builtinStates,
): string {
  return stateOf(task, statesOrBuiltin(states)).id;
}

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

/**
 * Hue (OKLCH degrees) of a label: the colour the team gave it in the workflow, or a stable hue
 * from its name for labels that are not in the catalogue.
 */
export function labelHue(label: string, catalogue: TaskLabel[] = []): number {
  const known = findLabel(catalogue, label);
  if (known) return known.hue;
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

export { eventCode };

/** The mock board owns its edits. Only unseen assignments can update an existing card. */
export function mergeAssignments(board: Task[], tasks: Task[]) {
  const incoming = new Map(tasks.map((task) => [task.id, task]));
  const kept = board.map((task) => {
    const latest = incoming.get(task.id);
    incoming.delete(task.id);
    const assigned = latest?.events.at(-1);
    if (!latest || !assigned || assigned.text !== eventCode.assigned(latest.assigneeAgentId ?? ''))
      return task;
    const known = new Set(task.events.map((event) => event.id));
    if (known.has(assigned.id)) return task;
    const added = latest.events.filter((event) => !known.has(event.id));
    return {
      ...task,
      assigneeAgentId: latest.assigneeAgentId,
      events: [...task.events, ...added],
      updatedAt: latest.updatedAt,
    };
  });
  return [...incoming.values(), ...kept];
}

export type ParsedEvent =
  | { kind: 'text'; text: string }
  | { kind: 'created' }
  | { kind: 'status'; stateId: string }
  | { kind: 'assigned'; agentId: string }
  | { kind: 'priority'; priority: TaskPriority };

export function parseEvent(text: string): ParsedEvent {
  if (!text.startsWith('::')) return { kind: 'text', text };
  const body = text.slice(2);
  const split = body.indexOf(':');
  const kind = split < 0 ? body : body.slice(0, split);
  const value = split < 0 ? '' : body.slice(split + 1);
  if (kind === 'created') return { kind: 'created' };
  if (kind === 'status') return { kind: 'status', stateId: value };
  if (kind === 'assigned') return { kind: 'assigned', agentId: value };
  if (kind === 'priority') return { kind: 'priority', priority: value as TaskPriority };
  return { kind: 'text', text };
}

/** The state an activity entry points at: a state id, or (older entries) a kind. */
export function eventState(id: string, states: WorkflowState[]): WorkflowState | undefined {
  const list = statesOrBuiltin(states);
  return (
    list.find((state) => state.id === id) ??
    (categories.includes(id as TaskStatus)
      ? stateOf({ status: id as TaskStatus }, list)
      : undefined)
  );
}
