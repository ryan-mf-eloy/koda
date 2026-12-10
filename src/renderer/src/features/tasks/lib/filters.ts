import type { Task, TaskPriority, TaskStatus } from '@/domain';
import { allStatuses, closedStatuses, priorities, priorityRank, type TaskSource } from './meta';

/** Sentinel used in the assignee filter for tasks with nobody on them. */
export const UNASSIGNED = 'unassigned';

export interface TaskFilters {
  assignees: string[];
  priorities: TaskPriority[];
  labels: string[];
  sources: TaskSource[];
}

export type FilterKey = keyof TaskFilters;

export const emptyFilters: TaskFilters = { assignees: [], priorities: [], labels: [], sources: [] };

export function activeFilterCount(filters: TaskFilters): number {
  return (
    filters.assignees.length +
    filters.priorities.length +
    filters.labels.length +
    filters.sources.length
  );
}

/** Adds the value when missing, removes it when present. */
export function toggleFilter<K extends FilterKey>(
  filters: TaskFilters,
  key: K,
  value: TaskFilters[K][number],
): TaskFilters {
  const list = filters[key] as string[];
  const next = list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
  return { ...filters, [key]: next };
}

export interface FilterOptions {
  filters: TaskFilters;
  query: string;
  /** When false, done and cancelled tasks are left out. */
  showClosed: boolean;
}

function matchesQuery(task: Task, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    task.title.toLowerCase().includes(q) ||
    task.key.toLowerCase().includes(q) ||
    task.labels.some((label) => label.toLowerCase().includes(q))
  );
}

/** Applies search, filter chips and the "show closed" toggle, keeping the input order. */
export function filterTasks(tasks: Task[], { filters, query, showClosed }: FilterOptions): Task[] {
  return tasks.filter((task) => {
    if (!showClosed && closedStatuses.has(task.status)) return false;
    if (!matchesQuery(task, query)) return false;
    if (
      filters.assignees.length > 0 &&
      !filters.assignees.includes(task.assigneeAgentId ?? UNASSIGNED)
    )
      return false;
    if (filters.priorities.length > 0 && !filters.priorities.includes(task.priority)) return false;
    if (filters.labels.length > 0 && !task.labels.some((label) => filters.labels.includes(label)))
      return false;
    if (filters.sources.length > 0 && !filters.sources.includes(task.source ?? 'koda'))
      return false;
    return true;
  });
}

/** Every label in use, alphabetically. */
export function collectLabels(tasks: Task[]): string[] {
  return [...new Set(tasks.flatMap((task) => task.labels))].sort((a, b) => a.localeCompare(b));
}

export type GroupBy = 'status' | 'assignee' | 'priority';

export interface TaskGroup {
  /** A status, a priority, an agent id or `unassigned`. */
  id: string;
  tasks: Task[];
}

/**
 * Groups for the list view in a fixed, meaningful order. Empty groups are dropped.
 * `agentOrder` decides the order of assignee groups (unassigned last).
 */
export function groupTasks(
  tasks: Task[],
  groupBy: GroupBy,
  agentOrder: string[] = [],
): TaskGroup[] {
  let order: string[];
  let keyOf: (task: Task) => string;
  if (groupBy === 'status') {
    order = allStatuses;
    keyOf = (task) => task.status;
  } else if (groupBy === 'priority') {
    order = priorities;
    keyOf = (task) => task.priority;
  } else {
    const seen = tasks.map((task) => task.assigneeAgentId ?? UNASSIGNED);
    order = [...new Set([...agentOrder, ...seen.filter((id) => id !== UNASSIGNED)]), UNASSIGNED];
    keyOf = (task) => task.assigneeAgentId ?? UNASSIGNED;
  }
  return order
    .map((id) => ({ id, tasks: tasks.filter((task) => keyOf(task) === id) }))
    .filter((group) => group.tasks.length > 0);
}

/** Tasks of one board column, in board order. */
export function columnTasks(tasks: Task[], status: TaskStatus): Task[] {
  return tasks.filter((task) => task.status === status);
}

export function byPriority(a: Task, b: Task): number {
  return priorityRank[a.priority] - priorityRank[b.priority];
}
