import { describe, expect, it } from 'vitest';
import type { Agent, FileChange, Pipeline, Provider, PullRequest, Repo, Task } from '@/domain';
import {
  agentState,
  changeTotals,
  currentWorktree,
  dayPart,
  firstName,
  isSameDay,
  openPullRequests,
  pullStatus,
  checksState,
  recentPipelines,
  activeTasks,
  tasksByAgent,
  taskState,
  capRows,
  summarizeAgents,
  summarizeTasks,
  tightestLimit,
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
  it('puts who needs you, then who failed first; everyone else keeps data order', () => {
    const team = [
      agent('a', 'idle'),
      agent('b', 'working', 'Running tests'),
      agent('c', 'error'),
      agent('d', 'waiting'),
      agent('e', 'speaking'),
      agent('f', 'sleeping'),
    ];
    const summary = summarizeAgents(team, (item) => ({ mood: item.mood, activity: item.activity }));
    expect(summary.team.map((entry) => entry.agent.id)).toEqual(['d', 'c', 'a', 'b', 'e', 'f']);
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
      provider('a', [{ id: 'w', label: 'Weekly', used: 0.6, resetsInSeconds: 100, stale: false }]),
      provider('b', [
        { id: '5h', label: '5h', used: 0.83, resetsInSeconds: 500, stale: false },
        { id: 'w', label: 'Weekly', used: 0.83, resetsInSeconds: 200, stale: false },
      ]),
      provider(
        'c',
        [{ id: 'w', label: 'Weekly', used: 0.99, resetsInSeconds: 1, stale: false }],
        'error',
      ),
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
      { path: 'a', added: 10, removed: 2 },
      { path: 'b', added: 0, removed: 4 },
    ] as FileChange[];
    expect(changeTotals(changes)).toEqual({ files: 2, added: 10, removed: 6 });
    // A staged file with further edits also has a working-tree row.
    expect(changeTotals(changes.map((row) => ({ ...row, path: 'a' })))).toEqual({
      files: 1,
      added: 10,
      removed: 6,
    });
  });

  it('lists open and draft pull requests, the ones that want attention first', () => {
    const pulls = [
      pull(5, {}),
      pull(1, {}),
      pull(2, { state: 'draft' }),
      pull(3, { reviewDecision: 'approved' }),
      pull(4, { state: 'merged' }),
      pull(6, { reviewDecision: 'changes-requested' }),
      pull(7, { reviewDecision: 'approved', checks: [{ status: 'failure' }] as never }),
    ];
    expect(openPullRequests(pulls).map((item) => item.number)).toEqual([6, 7, 1, 5, 3, 2]);
  });

  it('names what a pull request waits on and sums up its checks', () => {
    expect(pullStatus(pull(1, { state: 'draft', reviewDecision: 'approved' }))).toBe('draft');
    expect(pullStatus(pull(1, { reviewDecision: 'changes-requested' }))).toBe('changes-requested');
    const checks = (...status: string[]) => status.map((item) => ({ status: item })) as never;
    expect(checksState(pull(1, { checks: checks('success', 'failure', 'running') }))).toBe(
      'failure',
    );
    expect(checksState(pull(1, { checks: checks('success', 'queued') }))).toBe('running');
    expect(checksState(pull(1, { checks: checks('success', 'skipped') }))).toBe('success');
    expect(checksState(pull(1, {}))).toBe('none');
  });

  it('orders pipelines newest first without touching the input', () => {
    const pipelines = [
      { id: 'old', startedAt: hoursAgo(5) },
      { id: 'new', startedAt: hoursAgo(1) },
      { id: 'mid', startedAt: hoursAgo(3) },
    ] as Pipeline[];
    expect(recentPipelines(pipelines).map((item) => item.id)).toEqual(['new', 'mid', 'old']);
    expect(pipelines[0]?.id).toBe('old');
  });
});

describe('active tasks', () => {
  const board = [
    task('1', 'in-progress', { assigneeAgentId: 'rune', priority: 'high' }),
    task('2', 'backlog', { assigneeAgentId: 'rune' }),
    task('3', 'needs-you', { assigneeAgentId: 'rune' }),
    task('4', 'in-review', { assigneeAgentId: 'juno', priority: 'low' }),
    task('5', 'in-review', { priority: 'urgent' }),
    task('6', 'done', { assigneeAgentId: 'juno' }),
    task('7', 'planned', { assigneeAgentId: 'juno' }),
  ];

  it('keeps what needs you, is in review or in progress, in that order, most urgent first', () => {
    expect(activeTasks(board).map((item) => item.id)).toEqual(['3', '5', '4', '1']);
  });

  it('groups active tasks by assignee and leaves unassigned ones out', () => {
    const byAgent = tasksByAgent(board);
    expect(byAgent.get('rune')?.map((item) => item.id)).toEqual(['3', '1']);
    expect(byAgent.get('juno')?.map((item) => item.id)).toEqual(['4']);
    expect(byAgent.size).toBe(2);
  });

  it("resolves a task's workflow state, falling back to the first of its kind", () => {
    const workflow = {
      states: [
        { id: 'doing', category: 'in-progress', hue: 80 },
        { id: 'staging', name: 'Staging', category: 'in-progress', hue: 200 },
      ],
    } as never;
    expect(taskState(task('1', 'in-progress', { stateId: 'staging' }), workflow)).toEqual({
      category: 'in-progress',
      hue: 200,
      name: 'Staging',
    });
    expect(taskState(task('1', 'in-progress'), workflow).hue).toBe(80);
    expect(taskState(task('1', 'in-review'), workflow)).toEqual({
      category: 'in-review',
      hue: null,
    });
  });

  it('caps rows and counts the rest', () => {
    expect(capRows([1, 2, 3], 2)).toEqual({ shown: [1, 2], more: 1 });
    expect(capRows([1], 4)).toEqual({ shown: [1], more: 0 });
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
