import type { ID, ISODate } from './common';
import type { RoutineTrigger } from './agent';

export type TaskStatus =
  'needs-you' | 'planned' | 'in-progress' | 'in-review' | 'done' | 'cancelled';

export type TaskPriority = 'urgent' | 'high' | 'medium' | 'low' | 'none';

export interface TaskEvent {
  id: ID;
  at: ISODate;
  actor: { kind: 'user' } | { kind: 'agent'; agentId: ID };
  text: string;
}

export interface Task {
  id: ID;
  /** Short human key, e.g. "KODA-41". */
  key: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeAgentId?: ID;
  labels: string[];
  /** Why the task is blocked on the user, when status is needs-you. */
  waitingReason?: string;
  subtasks: { id: ID; title: string; done: boolean }[];
  links: { kind: 'conversation' | 'pull-request' | 'issue' | 'url'; label: string; href: string }[];
  events: TaskEvent[];
  source?: 'koda' | 'github' | 'gitlab' | 'linear' | 'jira';
  createdAt: ISODate;
  updatedAt: ISODate;
  dueAt?: ISODate;
}

export interface AutomationRun {
  id: ID;
  startedAt: ISODate;
  durationSeconds: number;
  status: 'success' | 'failed' | 'running' | 'skipped';
  summary: string;
  tokens: number;
  costUsd: number;
}

export interface Automation {
  id: ID;
  name: string;
  description: string;
  agentId: ID;
  trigger: RoutineTrigger;
  prompt: string;
  /** Where the result is delivered. */
  destination: { kind: 'conversation' | 'inbox' | 'none'; label: string };
  enabled: boolean;
  runs: AutomationRun[];
  nextRunAt?: ISODate;
  createdAt: ISODate;
}

export interface InboxItem {
  id: ID;
  kind: 'decision' | 'mention' | 'finished' | 'failed' | 'automation' | 'review';
  title: string;
  body: string;
  agentId?: ID;
  href: string;
  at: ISODate;
  read: boolean;
  /** Where it happened, e.g. "#launch" or "acme/web #412". */
  source?: string;
  /** Longer content for the preview: what a decision will do, a summary, or an error log. */
  detail?: string;
}
