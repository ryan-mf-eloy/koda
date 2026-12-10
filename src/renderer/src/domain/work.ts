import type { ID, ISODate } from './common';
import type { RoutineTrigger } from './agent';

/**
 * The kind of a workflow state. Every state a team defines belongs to one kind, so the rest of the
 * app (agent home, status bar, search) can reason about a task without knowing the team's names.
 */
export type TaskStatus =
  'backlog' | 'needs-you' | 'planned' | 'in-progress' | 'in-review' | 'done' | 'cancelled';

/** One state of the team's workflow, e.g. "In review" or a custom "Staging". */
export interface WorkflowState {
  id: ID;
  /** Set once someone names or renames the state; built-in states fall back to a translated name. */
  name?: string;
  category: TaskStatus;
  /** OKLCH hue in degrees; `null` draws the state in the neutral grey. */
  hue: number | null;
  description?: string;
}

/** A label tasks can carry. Tasks reference labels by name. */
export interface TaskLabel {
  id: ID;
  name: string;
  /** OKLCH hue in degrees. */
  hue: number;
  description?: string;
  /** Optional group, shown as "group / name" (e.g. "type / bug"). */
  group?: string;
}

/** Something that happens to the work behind a task and can move the task by itself. */
export type WorkflowTrigger =
  | 'agent-started'
  | 'agent-question'
  | 'agent-finished'
  | 'agent-failed'
  | 'branch-created'
  | 'pr-draft'
  | 'pr-opened'
  | 'review-requested'
  | 'changes-requested'
  | 'pr-approved'
  | 'checks-failed'
  | 'pr-merged'
  | 'pr-closed';

/** "When <trigger> happens, move the task to <state>". `stateId: null` leaves the task alone. */
export interface WorkflowRule {
  trigger: WorkflowTrigger;
  stateId: ID | null;
}

export interface TaskWorkflow {
  /** In board order. States of one category sit together. */
  states: WorkflowState[];
  labels: TaskLabel[];
  /** One entry per trigger. */
  rules: WorkflowRule[];
}

export type PullStage =
  'draft' | 'open' | 'review-requested' | 'changes-requested' | 'approved' | 'merged' | 'closed';

/** Where the implementation of a task stands: its branch, pull request and the agent's run. */
export interface TaskDevelopment {
  branch?: { repo: string; name: string; commits: number };
  pull?: {
    repo: string;
    number: number;
    title: string;
    stage: PullStage;
    checks: 'passing' | 'failing' | 'running' | 'none';
    additions: number;
    deletions: number;
    href: string;
    reviewerAgentId?: ID;
  };
  run?: {
    agentId: ID;
    state: 'working' | 'waiting' | 'finished' | 'failed';
    /** What the agent is doing or last did, one line. */
    summary: string;
    at: ISODate;
    href?: string;
  };
}

export type TaskPriority = 'urgent' | 'high' | 'medium' | 'low' | 'none';

export interface TaskEvent {
  id: ID;
  at: ISODate;
  actor: { kind: 'user' } | { kind: 'agent'; agentId: ID };
  text: string;
  /** Set when a workflow rule made the change, e.g. the pull request was merged. */
  via?: WorkflowTrigger;
}

export interface Task {
  id: ID;
  /** Short human key, e.g. "KODA-41". */
  key: string;
  title: string;
  description: string;
  /** Kind of the task's current state; kept in step with `stateId`. */
  status: TaskStatus;
  /** The workflow state the task is in. Absent means the first state of its `status` kind. */
  stateId?: ID;
  priority: TaskPriority;
  assigneeAgentId?: ID;
  labels: string[];
  /** Why the task is blocked on the user, when status is needs-you. */
  waitingReason?: string;
  subtasks: { id: ID; title: string; done: boolean }[];
  links: { kind: 'conversation' | 'pull-request' | 'issue' | 'url'; label: string; href: string }[];
  events: TaskEvent[];
  source?: 'koda' | 'github' | 'gitlab' | 'linear' | 'jira';
  development?: TaskDevelopment;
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
