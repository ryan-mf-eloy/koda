import { describe, expect, it } from 'vitest';
import type {
  Agent,
  FileChange,
  Pipeline,
  Provider,
  PullRequest,
  Repo,
  Task,
  UsagePoint,
} from '@/domain';
import {
  agentState,
  changeTotals,
  currentWorktree,
  dayPart,
  firstName,
  isSameDay,
  latestPipeline,
  openPulls,
  pullsAwaitingReview,
  summarizeAgents,
  summarizeTasks,
  teamFit,
  tightestLimit,
  weekEndingToday,
} from './summary';

const NOW = new Date(2026, 11, 10, 15, 0);
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString();

function task(id: string, status: Task['status'], extra: Partial<Task> = {}): Task {
  return {
    id,
    key: `KODA-${id}`,
    title: `Task ${id}`,
    description: '',
    status,
    priority: 'medium',
    labels: [],
    subtasks: [],
    links: [],
    events: [],
    createdAt: hoursAgo(100),
    updatedAt: hoursAgo(1),
    ...extra,
  };
}

function agent(id: string, mood: Agent['mood'], activity?: string): Agent {
  return { id, name: id, mood, activity } as Agent;
}

function provider(id: string, usage: Provider['usage'], status: Provider['status'] = 'connected') {
  return { id, name: id, status, usage } as Provider;
}

function pull(number: number, extra: Partial<PullRequest>): PullRequest {
  return {
    number,
    repoId: 'web',
    state: 'open',
    reviewDecision: 'review-required',
    updatedAt: hoursAgo(number),
    ...extra,
  } as PullRequest;
}

describe('summarizeTasks', () => {
  it('lists what needs the user first by priority, then by recency', () => {
    const summary = summarizeTasks(
      [
        task('1', 'needs-you', { priority: 'low', updatedAt: hoursAgo(0.5) }),
        task('2', 'needs-you', { priority: 'urgent', updatedAt: hoursAgo(5) }),
        task('3', 'needs-you', { priority: 'low', updatedAt: hoursAgo(0.1) }),
        task('4', 'in-progress'),
      ],
      NOW,
    );
    expect(summary.needsYou.map((item) => item.id)).toEqual(['2', '3', '1']);
  });

  it('counts in progress, in review and done today only', () => {
    const summary = summarizeTasks(
      [
        task('1', 'in-progress'),
        task('2', 'in-progress'),
        task('3', 'in-review'),
        task('4', 'done', { updatedAt: hoursAgo(2) }),
        task('5', 'done', { updatedAt: hoursAgo(30) }),
        task('6', 'cancelled'),
      ],
      NOW,
    );
    expect(summary).toMatchObject({ inProgress: 2, inReview: 1, doneToday: 1, open: 3 });
  });

  it('is empty for a fresh board', () => {
    expect(summarizeTasks([], NOW)).toMatchObject({ needsYou: [], open: 0, doneToday: 0 });
  });
});

describe('summarizeAgents', () => {
  it('puts who needs you, then who failed, then who works first; keeps data order otherwise', () => {
    const team = [
      agent('a', 'idle'),
      agent('b', 'working', 'Running tests'),
      agent('c', 'error'),
      agent('d', 'waiting'),
      agent('e', 'speaking'),
      agent('f', 'sleeping'),
    ];
    const summary = summarizeAgents(team, (item) => ({ mood: item.mood, activity: item.activity }));
    expect(summary.team.map((entry) => entry.agent.id)).toEqual(['d', 'c', 'b', 'e', 'a', 'f']);
    expect(summary.active.map((entry) => entry.agent.id)).toEqual(['d', 'c', 'b', 'e']);
    expect(summary).toMatchObject({ working: 2, needsYou: 1, failed: 1 });
  });

  it('follows the live mood over the record', () => {
    const summary = summarizeAgents([agent('a', 'idle')], () => ({
      mood: 'thinking',
      activity: 'Planning',
    }));
    expect(summary.working).toBe(1);
    expect(summary.active[0]?.activity).toBe('Planning');
  });

  it('maps moods to states', () => {
    expect(agentState('waiting')).toBe('needs-you');
    expect(agentState('error')).toBe('failed');
    expect(agentState('thinking')).toBe('working');
    expect(agentState('success')).toBe('resting');
  });
});

describe('tightestLimit', () => {
  it('picks the most used window of a connected provider; ties reset sooner', () => {
    const result = tightestLimit([
      provider('a', [{ id: 'w', label: 'Weekly', used: 0.6, resetsInSeconds: 100 }]),
      provider('b', [
        { id: '5h', label: '5h', used: 0.83, resetsInSeconds: 500 },
        { id: 'w', label: 'Weekly', used: 0.83, resetsInSeconds: 200 },
      ]),
      provider('c', [{ id: 'w', label: 'Weekly', used: 0.99, resetsInSeconds: 1 }], 'error'),
    ]);
    expect(result?.provider.id).toBe('b');
    expect(result?.window.id).toBe('w');
  });

  it('is undefined without limits', () => {
    expect(tightestLimit([provider('a', [])])).toBeUndefined();
  });
});

describe('git', () => {
  const repos = [
    {
      id: 'web',
      worktrees: [
        { id: 'main', branch: 'main', primary: true },
        { id: 'feat', branch: 'feature/x' },
      ],
    },
    { id: 'api', worktrees: [{ id: 'api-main', branch: 'trunk', primary: true }] },
  ] as Repo[];

  it('finds the worktree on the current branch, else the first primary one', () => {
    expect(currentWorktree(repos, 'trunk')?.worktree.id).toBe('api-main');
    expect(currentWorktree(repos, 'gone')?.worktree.id).toBe('main');
    expect(currentWorktree(repos)?.repo.id).toBe('web');
    expect(currentWorktree([], 'main')).toBeUndefined();
  });

  it('adds up uncommitted changes', () => {
    const changes = [
      { added: 10, removed: 2 },
      { added: 0, removed: 4 },
    ] as FileChange[];
    expect(changeTotals(changes)).toEqual({ files: 2, added: 10, removed: 6 });
  });

  it('keeps open pull requests waiting for review, newest first', () => {
    const pulls = [
      pull(5, {}),
      pull(1, {}),
      pull(2, { state: 'draft' }),
      pull(3, { reviewDecision: 'approved' }),
      pull(4, { state: 'merged' }),
    ];
    expect(pullsAwaitingReview(pulls).map((item) => item.number)).toEqual([1, 5]);
    expect(openPulls(pulls)).toBe(4);
  });

  it('takes the latest pipeline of the branch, else of the repository', () => {
    const pipelines = [
      { id: 'old', branch: 'feature/x', startedAt: hoursAgo(5) },
      { id: 'new', branch: 'feature/x', startedAt: hoursAgo(1) },
      { id: 'main', branch: 'main', startedAt: hoursAgo(0.1) },
    ] as Pipeline[];
    expect(latestPipeline(pipelines, 'feature/x')?.id).toBe('new');
    expect(latestPipeline(pipelines, 'other')?.id).toBe('main');
    expect(latestPipeline([], 'main')).toBeUndefined();
  });
});

describe('cost week', () => {
  it("replaces today's point with the live figure", () => {
    const week = [{ costUsd: 3 }, { costUsd: 40 }] as UsagePoint[];
    expect(weekEndingToday(week, 14.62).map((point) => point.costUsd)).toEqual([3, 14.62]);
    expect(weekEndingToday([], 5)).toEqual([]);
  });
});

describe('teamFit', () => {
  it('uses large mascots when the team fits, small ones next, then "+N"', () => {
    expect(teamFit(420, 7)).toEqual({ size: 'lg', shown: 7 });
    expect(teamFit(330, 7)).toEqual({ size: 'md', shown: 7 });
    expect(teamFit(280, 7)).toEqual({ size: 'md', shown: 5 });
    expect(teamFit(0, 7)).toEqual({ size: 'md', shown: 0 });
  });
});

describe('greeting', () => {
  it('names the part of the day', () => {
    expect([6, 12, 19, 2].map(dayPart)).toEqual(['morning', 'afternoon', 'evening', 'night']);
  });

  it('greets by first name', () => {
    expect(firstName('  Maya Costa ')).toBe('Maya');
  });

  it('compares calendar days', () => {
    expect(isSameDay(new Date(2026, 0, 1, 0, 1), new Date(2026, 0, 1, 23, 59))).toBe(true);
    expect(isSameDay(new Date(2026, 0, 1), new Date(2026, 0, 2))).toBe(false);
  });
});
