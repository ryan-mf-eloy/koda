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
  UsagePoint,
  UsageWindow,
  Worktree,
} from '@/domain';

/* Pure summaries behind the home screen. No React, no services: fixtures in, numbers out. */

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
  /** The whole team in a stable order: needs you, failed, working, then the rest (data order). */
  team: AgentNow[];
  /** Agents with something to say: needs you, failed, working — in that order. */
  active: AgentNow[];
  working: number;
  needsYou: number;
  failed: number;
}

const stateRank: Record<AgentState, number> = { 'needs-you': 0, failed: 1, working: 2, resting: 3 };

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

/**
 * The report's last seven days with today's point set to the live figure the status bar shows,
 * so the bar for today and the headline number agree.
 */
export function weekEndingToday(week: UsagePoint[], todayCostUsd: number): UsagePoint[] {
  if (week.length === 0) return week;
  const last = week[week.length - 1]!;
  return [...week.slice(0, -1), { ...last, costUsd: todayCostUsd }];
}

export interface TightestLimit {
  provider: Provider;
  window: UsageWindow;
}

/**
 * The usage window closest to its limit across connected providers; ties reset sooner first.
 * Same ordering as the status bar's usage chips.
 */
export function tightestLimit(providers: Provider[]): TightestLimit | undefined {
  let best: TightestLimit | undefined;
  for (const provider of providers) {
    if (provider.status !== 'connected') continue;
    for (const window of provider.usage) {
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
  return changes.reduce<ChangeTotals>(
    (sum, change) => ({
      files: sum.files + 1,
      added: sum.added + change.added,
      removed: sum.removed + change.removed,
    }),
    { files: 0, added: 0, removed: 0 },
  );
}

/** Open, non-draft pull requests still waiting for a review, newest activity first. */
export function pullsAwaitingReview(pulls: PullRequest[]): PullRequest[] {
  return pulls
    .filter((pull) => pull.state === 'open' && pull.reviewDecision === 'review-required')
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

export function openPulls(pulls: PullRequest[]): number {
  return pulls.filter((pull) => pull.state === 'open' || pull.state === 'draft').length;
}

/** The latest pipeline on `branch`, else the latest in the repository. */
export function latestPipeline(pipelines: Pipeline[], branch?: string): Pipeline | undefined {
  const newest = (list: Pipeline[]) =>
    [...list].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0];
  const onBranch = branch ? pipelines.filter((pipeline) => pipeline.branch === branch) : [];
  return newest(onBranch) ?? newest(pipelines);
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

export interface TeamFit {
  size: 'lg' | 'md';
  /** How many mascots to draw; the rest become a "+N" link. */
  shown: number;
}

/** Width of one mascot slot (avatar + hit padding + gap). */
export const TEAM_SLOT = { lg: 60, md: 46 } as const;

/**
 * Picks the largest mascot size at which the whole team fits in `width`; when even the small size
 * does not fit, keeps as many as fit and leaves one slot for "+N".
 */
export function teamFit(width: number, count: number): TeamFit {
  if (count * TEAM_SLOT.lg <= width) return { size: 'lg', shown: count };
  if (count * TEAM_SLOT.md <= width) return { size: 'md', shown: count };
  const slots = Math.floor(width / TEAM_SLOT.md);
  return { size: 'md', shown: Math.max(0, Math.min(count, slots - 1)) };
}
