import type {
  Agent,
  AgentMood,
  FileChange,
  Pipeline,
  Provider,
  PullRequest,
  Repo,
  Task,
  TaskPriority,
  TaskStatus,
  TaskWorkflow,
  Worktree,
} from '@/domain';
import { knownWindows, type KnownUsageWindow } from '@/shared/models';

export type HomePull = Pick<
  PullRequest,
  'number' | 'repoId' | 'title' | 'author' | 'reviewDecision' | 'state' | 'checks' | 'updatedAt'
>;
export type HomePipeline = Pick<
  Pipeline,
  'id' | 'repoId' | 'name' | 'status' | 'startedAt' | 'commitMessage' | 'branch'
>;

const priorityRank: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
  none: 4,
};

/** True when two dates fall on the same local calendar day. */
export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export interface TasksSummary {
  /** Every task waiting on the user, most urgent first, then most recently touched. */
  needsYou: Task[];
  inProgress: number;
  inReview: number;
  /** Tasks that reached a done state today (by their last update). */
  doneToday: number;
  /** Open tasks of any kind; zero means a fresh or finished board. */
  open: number;
}

export function summarizeTasks(tasks: Task[], now: Date): TasksSummary {
  const needsYou = tasks
    .filter((task) => task.status === 'needs-you')
    .sort(
      (a, b) =>
        priorityRank[a.priority] - priorityRank[b.priority] ||
        Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
    );
  const count = (status: Task['status']) => tasks.filter((task) => task.status === status).length;
  return {
    needsYou,
    inProgress: count('in-progress'),
    inReview: count('in-review'),
    doneToday: tasks.filter(
      (task) => task.status === 'done' && isSameDay(new Date(task.updatedAt), now),
    ).length,
    open: tasks.filter((task) => task.status !== 'done' && task.status !== 'cancelled').length,
  };
}

/** Work that is moving or waiting on someone, in the order the home screen reads it. */
const activeRank: Partial<Record<TaskStatus, number>> = {
  'needs-you': 0,
  'in-review': 1,
  'in-progress': 2,
};

/** Tasks that need the user, are in review or in progress — in that order, most urgent first. */
export function activeTasks(tasks: Task[]): Task[] {
  return tasks
    .filter((task) => activeRank[task.status] !== undefined)
    .sort(
      (a, b) =>
        activeRank[a.status]! - activeRank[b.status]! ||
        priorityRank[a.priority] - priorityRank[b.priority] ||
        Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
    );
}

/** Active tasks by assignee, each list in `activeTasks` order. Unassigned tasks are left out. */
export function tasksByAgent(tasks: Task[]): Map<string, Task[]> {
  const byAgent = new Map<string, Task[]>();
  for (const task of activeTasks(tasks)) {
    if (!task.assigneeAgentId) continue;
    const list = byAgent.get(task.assigneeAgentId) ?? [];
    list.push(task);
    byAgent.set(task.assigneeAgentId, list);
  }
  return byAgent;
}

/** The workflow state a task is in: its own, else the first state of its kind, else neutral. */
export function taskState(
  task: Pick<Task, 'status' | 'stateId'>,
  workflow?: Pick<TaskWorkflow, 'states'>,
): { category: TaskStatus; hue: number | null; name?: string } {
  const states = workflow?.states ?? [];
  const state =
    states.find((item) => item.id === task.stateId) ??
    states.find((item) => item.category === task.status);
  return state
    ? { category: state.category, hue: state.hue, name: state.name }
    : { category: task.status, hue: null };
}

/** Splits a list into the rows that fit and how many are left for a "+N" link. */
export function capRows<T>(items: T[], max: number): { shown: T[]; more: number } {
  const shown = items.slice(0, Math.max(0, max));
  return { shown, more: items.length - shown.length };
}

export type AgentState = 'needs-you' | 'failed' | 'working' | 'resting';

/** What an agent's mood means for the person looking at the home screen. */
export function agentState(mood: AgentMood): AgentState {
  if (mood === 'waiting') return 'needs-you';
  if (mood === 'error') return 'failed';
  if (mood === 'thinking' || mood === 'working' || mood === 'speaking') return 'working';
  return 'resting';
}

export interface AgentNow {
  agent: Agent;
  mood: AgentMood;
  activity?: string;
  state: AgentState;
}

export interface AgentsSummary {
  /**
   * The whole team: who needs you, then who failed, then everyone else in data order. Working and
   * resting agents keep their place, so rows do not jump as live moods change.
   */
  team: AgentNow[];
  /** Agents with something to say: needs you, failed, working — in that order. */
  active: AgentNow[];
  working: number;
  needsYou: number;
  failed: number;
}

const stateRank: Record<AgentState, number> = { 'needs-you': 0, failed: 1, working: 2, resting: 2 };

/**
 * `now` resolves an agent's current mood and activity (the live store, or the record). Kept as a
 * parameter so the summary stays pure.
 */
export function summarizeAgents(
  agents: Agent[],
  now: (agent: Agent) => { mood: AgentMood; activity?: string },
): AgentsSummary {
  const team = agents
    .map((agent, index) => {
      const { mood, activity } = now(agent);
      return { entry: { agent, mood, activity, state: agentState(mood) }, index };
    })
    .sort((a, b) => stateRank[a.entry.state] - stateRank[b.entry.state] || a.index - b.index)
    .map(({ entry }) => entry);
  const count = (state: AgentState) => team.filter((entry) => entry.state === state).length;
  return {
    team,
    active: team.filter((entry) => entry.state !== 'resting'),
    working: count('working'),
    needsYou: count('needs-you'),
    failed: count('failed'),
  };
}

export interface TightestLimit {
  provider: Provider;
  window: KnownUsageWindow;
}

/**
 * The usage window closest to its limit across connected providers; ties reset sooner first.
 * Same ordering as the status bar's usage chips.
 */
export function tightestLimit(providers: Provider[]): TightestLimit | undefined {
  let best: TightestLimit | undefined;
  for (const provider of providers) {
    if (provider.status !== 'connected') continue;
    for (const window of knownWindows(provider.usage)) {
      if (
        !best ||
        window.used > best.window.used ||
        (window.used === best.window.used && window.resetsInSeconds < best.window.resetsInSeconds)
      ) {
        best = { provider, window };
      }
    }
  }
  return best;
}

export interface CurrentWorktree {
  repo: Repo;
  worktree: Worktree;
}

/**
 * The worktree the user is on: the one checked out on `branch` (what the status bar shows), else
 * the first repository's primary worktree.
 */
export function currentWorktree(repos: Repo[], branch?: string): CurrentWorktree | undefined {
  if (branch) {
    for (const repo of repos) {
      const worktree = repo.worktrees.find((item) => item.branch === branch);
      if (worktree) return { repo, worktree };
    }
  }
  const repo = repos[0];
  const worktree = repo?.worktrees.find((item) => item.primary) ?? repo?.worktrees[0];
  return repo && worktree ? { repo, worktree } : undefined;
}

export interface ChangeTotals {
  files: number;
  added: number;
  removed: number;
}

export function changeTotals(changes: FileChange[]): ChangeTotals {
  const paths = new Set(changes.map((file) => file.path));
  return changes.reduce<ChangeTotals>(
    (sum, file) => ({
      files: paths.size,
      added: sum.added + file.added,
      removed: sum.removed + file.removed,
    }),
    { files: 0, added: 0, removed: 0 },
  );
}

/** What a pull request is waiting on, as one word for the row. */
export type PullStatus = 'draft' | 'changes-requested' | 'review-required' | 'approved';

export function pullStatus(pull: HomePull): PullStatus {
  if (pull.state === 'draft') return 'draft';
  return pull.reviewDecision;
}

export type ChecksState = 'failure' | 'running' | 'success' | 'none';

/** The checks of a pull request as one state: any failure wins, then anything still running. */
export function checksState(pull: HomePull): ChecksState {
  const checks = pull.checks ?? [];
  if (checks.some((check) => check.status === 'failure')) return 'failure';
  if (checks.some((check) => check.status === 'running' || check.status === 'queued')) {
    return 'running';
  }
  return checks.some((check) => check.status === 'success') ? 'success' : 'none';
}

/** How soon a pull request wants a person: broken or sent back first, drafts last. */
function pullRank(pull: HomePull): number {
  const status = pullStatus(pull);
  if (status === 'draft') return 3;
  if (status === 'changes-requested' || checksState(pull) === 'failure') return 0;
  return status === 'review-required' ? 1 : 2;
}

/** Open and draft pull requests, the ones that want attention first, then newest activity. */
export function openPullRequests(pulls: HomePull[]): HomePull[] {
  return pulls
    .filter((pull) => pull.state === 'open' || pull.state === 'draft')
    .sort((a, b) => pullRank(a) - pullRank(b) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

/** Pipeline runs, newest first. */
export function recentPipelines(pipelines: HomePipeline[]): HomePipeline[] {
  return [...pipelines].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
}

export type DayPart = 'morning' | 'afternoon' | 'evening' | 'night';

export function dayPart(hour: number): DayPart {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 23) return 'evening';
  return 'night';
}

/** First name for a greeting ("Maya Costa" → "Maya"). */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}
