import { describe, expect, it } from 'vitest';
import {
  resolveMeta,
  type ProcedureAccess,
  type ProcedureKind,
  type ProcedureMeta,
} from '../procedure-meta';
import {
  PullSummarySchema,
  PullRequestSchema,
  PipelineSummarySchema,
  PipelineSchema,
} from '../entities/forge';
import { contract } from './index';
import { meta } from './meta';

it.each(['added', 'removed', 'filesChanged', 'commits'] as const)(
  'L20 §5.8: %s distinguishes a missing forge statistic from a measured zero',
  (field) => {
    for (const { shape } of [PullSummarySchema, PullRequestSchema]) {
      expect(shape[field].parse(null)).toBeNull();
      expect(shape[field].parse(0)).toBe(0);
      expect(shape[field].parse(4)).toBe(4);
      for (const invalid of [undefined, -1, 1.5, '0'])
        expect(shape[field].safeParse(invalid).success).toBe(false);
    }
  },
);

it('L20 §5.9: an unclassified pipeline trigger stays visible without impersonating a manual run', () => {
  for (const { shape } of [PipelineSummarySchema, PipelineSchema]) {
    expect(shape.trigger.parse('other')).toBe('other');
    expect(shape.trigger.parse('manual')).toBe('manual');
    expect(shape.trigger.safeParse('untrusted-input').success).toBe(false);
  }
});

const all: Record<string, ProcedureMeta> = meta;
it('L05 §3.3 refreshes target capabilities after an agent edit or conversation handoff', () => {
  expect(all['runtimes.capabilities']?.topics?.({})).toEqual(
    expect.arrayContaining(['providers', 'agents', 'conversations', 'guardrails', 'settings']),
  );
});
it.each([
  ['listPulls', 'pulls'],
  ['getPull', 'pulls'],
  ['listIssues', 'issues'],
  ['listPipelines', 'pipelines'],
] as const)('L20 §3.1 refreshes %s after a forge cache write', (path, collection) => {
  expect(all['code.' + path]?.topics?.({ repoId: 'rep_test' })).toEqual(
    expect.arrayContaining(['repo:rep_test', 'integrations', 'git-profiles', collection]),
  );
});
const L = 'local-only';
const A = 'remote-with-approval';
const R = 'remote-allowed';
const groups: [ProcedureKind, ProcedureAccess, string][] = [
  [
    'query',
    R,
    `listHosts listRepos getRepo sourceControl diff log stashList listNotes listPulls getPull pullFiles pullDiff pullTimeline listIssues
 getIssue listPipelines getPipeline listTerminals listGitProfiles forgeStatus runtimes.list runtimes.capabilities`,
  ],
  ['query', L, 'providers.subscriptionOptions'],
  [
    'command',
    R,
    `fetch stage unstage addNote deleteNote sendNotes sendCommentsToAgent explainFailure refreshForge resizeTerminal
 renameTerminal closeTerminal runtimes.probe runtimes.revokeFullAccess`,
  ],
  [
    'command',
    A,
    `createWorktree removeWorktree runWorktreeScript discard commit stash stashPop push createPull updatePull submitReview
 addReviewComment replyThread resolveThread requestReview merge setAutoMerge rerunChecks cancelPipeline dispatchWorkflow
 fixChecks assignIssue killTerminal updateProject createTerminal restartTerminal writeTerminal`,
  ],
  [
    'command',
    L,
    `addProject trustProject confirmGitConfig removeProject approveScripts openInEditor createGitProfile updateGitProfile
 setDefaultGitProfile removeGitProfile deleteMergedBranch restoreGitProfiles runtimes.detect runtimes.setPath runtimes.setFlag runtimes.addLogin
 runtimes.signIn runtimes.openInstaller runtimes.acknowledgeFullAccess runtimes.addAcpAgent runtimes.trustAcpAgent`,
  ],
  ['stream', R, 'attachTerminal jobLog explanation'],
];

const ulid = '01JF0000000000000000000000';
const id = 'trm_' + ulid;
const worktreeId = 'wtr_' + ulid;
const repoId = 'rep_' + ulid;
const device = 'device:dev_01JF0000000000000000000000' as const;
const rules = (name: string) =>
  resolveMeta(all['code.' + name] ?? { kind: 'query', since: '', access: L });
describe('Code and external runtimes at the RPC boundary', () => {
  it('bounds PostgreSQL settings, separates consent from secrets and refuses a different connector', () => {
    const parse = contract.integrations.startConnect['~orpc'].inputSchema;
    const pg = (postgres: unknown) => ({
      id: 'postgres',
      mode: { kind: 'add' },
      method: 'connection-string',
      input: { postgres },
    });
    for (const timeoutSeconds of [1, 300])
      expect(parse?.safeParse(pg({ timeoutSeconds })).success).toBe(true);
    const risk = { host: 'db.test', port: 5432, tls: 'require' };
    const approved = pg({ tls: 'require', risk });
    expect(parse?.safeParse(approved).success).toBe(true);
    for (const invalid of [
      pg({ timeoutSeconds: 0 }),
      pg({ timeoutSeconds: 301 }),
      pg({ timeoutSeconds: 1.3 }),
      pg({ url: 'private' }),
      pg({ tls: 'disable', risk }),
      pg({ tls: 'require', risk: { ...risk, host: 'user@db.test' } }),
      { ...approved, id: 'github' },
      { ...approved, method: 'token' },
    ]) {
      expect(parse?.safeParse(invalid).success).toBe(false);
    }
  });
  it('keeps L20 §3 and L05 §3.3 access explicit on all 88 paths', () => {
    const seen = new Set<string>();
    for (const [kind, access, names] of groups)
      for (const name of names.split(/\s+/)) {
        const path = name.includes('.') ? name : 'code.' + name;
        seen.add(path);
        expect(all[path], path).toMatchObject({ since: '0.7', kind, access });
        expect(all[path]?.desktopApprovalOnly === true, path).toBe(
          ['createTerminal', 'restartTerminal', 'writeTerminal'].includes(name),
        );
      }
    expect(seen.size).toBe(88);
    expect(rules('attachTerminal').scope).toBe('observe');
    for (const name of ['sendNotes', 'sendCommentsToAgent', 'explainFailure'])
      expect(rules(name).scope).toBe('chat');
  });
  it('checks stored terminal identity and escalates preview and mixed project edits', () => {
    const close = rules('closeTerminal').accessFor;
    for (const stored of [undefined, { id, state: 'running' }, { id: 'other', state: 'exited' }])
      expect(close?.({ id }, stored, device)).toBe(A);
    expect(close?.({ id }, { id, state: 'exited' }, device)).toBe(R);
    const change = rules('updateProject').accessFor;
    expect(change?.({ repoId, gitProfileId: null }, undefined, device)).toBe(A);
    expect(change?.({ repoId, gitProfileId: null, remoteName: 'origin' }, undefined, device)).toBe(
      L,
    );
    const query = rules('getRepo').accessFor;
    expect(query?.({ repoId, preview: true }, undefined, device)).toBe(L);
    expect(query?.({ repoId }, undefined, device)).toBe(R);
  });
  it('rejects arbitrary local paths, stale shapes and missing write keys', () => {
    const api = contract.code;
    const add = api.addProject['~orpc'].inputSchema;
    expect(add?.safeParse({ path: '/some/path' }).success).toBe(false);
    expect(add?.safeParse({ path: 'a'.repeat(22) }).success).toBe(true);
    expect(api.trustProject['~orpc'].inputSchema?.safeParse({ repoId }).success).toBe(false);
    for (const [schema, input] of [
      [api.commit['~orpc'].inputSchema, { worktreeId, message: 'test' }],
      [api.push['~orpc'].inputSchema, { worktreeId }],
    ] as const) {
      expect(schema?.safeParse(input).success).toBe(false);
      expect(schema?.safeParse({ ...input, idempotencyKey: ulid }).success).toBe(true);
    }
    const stage = api.stage['~orpc'].inputSchema;
    expect(stage?.safeParse({ worktreeId, paths: Array<string>(5000).fill('x') }).success).toBe(
      true,
    );
    expect(stage?.safeParse({ worktreeId, paths: Array<string>(5001).fill('x') }).success).toBe(
      false,
    );
  });
  it('counts UTF-8 bytes and forbids an executable or environment in terminal creation', () => {
    const api = contract.code;
    const input = api.writeTerminal['~orpc'].inputSchema;
    const limit = 'á'.repeat(32768);
    expect(input?.safeParse({ id, data: limit }).success).toBe(true);
    expect(input?.safeParse({ id, data: limit + 'a' }).success).toBe(false);
    const create = api.createTerminal['~orpc'].inputSchema;
    expect(create?.safeParse({ cols: 2, rows: 500 }).success).toBe(true);
    for (const change of [{ cols: 1001 }, { rows: 0 }, { env: {} }, { argv: [] }, { shell: 'sh' }])
      expect(create?.safeParse({ cols: 80, rows: 20, ...change }).success).toBe(false);
  });
  it('distinguishes a published branch from an unpublished or unknown upstream', () => {
    const schema = contract.code.sourceControl['~orpc'].outputSchema;
    const base = {
      worktreeId,
      branch: 'feature',
      baseBranch: 'main',
      ahead: 0,
      behind: 1,
      changes: [],
      recentCommits: [],
      notes: [],
      truncated: false,
    };
    expect(schema?.parse(base)).not.toHaveProperty('pushed');
    for (const pushed of [false, true])
      expect(schema?.parse({ ...base, pushed })).toHaveProperty('pushed', pushed);
    expect(schema?.safeParse({ ...base, pushed: 'yes' }).success).toBe(false);
  });
  it('projects nonfatal checkout warnings and scopes automatic cleanup to a checkout', () => {
    const request = contract.code.updateProject['~orpc'].inputSchema;
    for (const keep of [true, false])
      expect(request?.safeParse({ repoId, cleanup: { worktreeId, keep } }).success).toBe(true);
    expect(
      request?.safeParse({ repoId, cleanup: { worktreeId: repoId, keep: true } }).success,
    ).toBe(false);
    expect(request?.safeParse({ repoId, cleanup: { worktreeId } }).success).toBe(false);
    const response = contract.code.createWorktree['~orpc'].outputSchema;
    const tree = {
      id: worktreeId,
      repoId,
      name: 'feature',
      branch: 'feature',
      baseBranch: 'main',
      primary: false,
      added: 0,
      removed: 0,
      sessionIds: [],
      status: 'idle',
      state: 'ready',
      setupState: 'none',
      keepAfterMerge: false,
    };
    const result = (warning: string) =>
      response?.safeParse({ changeSeq: 1, value: { ...tree, warnings: [warning] } }).success;
    expect(result('copy_limit')).toBe(true);
    expect(result('offline')).toBe(true);
    expect(result('unconfirmed')).toBe(false);
  });
  it('takes only an existing terminal id for restart, never a replacement command or path', () => {
    const schema = contract.code.restartTerminal['~orpc'].inputSchema;
    const id = 'trm_' + ulid;
    expect(schema?.safeParse({ id }).success).toBe(true);
    for (const i of [
      {},
      { id: repoId },
      { id, argv: ['echo'] },
      { id, cwd: '/other' },
      { id, title: 'other' },
    ])
      expect(schema?.safeParse(i).success).toBe(false);
  });
  it('requires explicit acceptance of the non-atomic deletion of one named merge head', () => {
    const schema = contract.code.deleteMergedBranch['~orpc'].inputSchema;
    const i = {
      repoId,
      number: 3,
      expectedHeadSha: 'a'.repeat(64),
      expectedSourceBranch: 'topic/feature',
    };
    expect(schema?.safeParse(i).success).toBe(false);
    const accepted = { ...i, acceptNonAtomicHead: true };
    expect(schema?.safeParse(accepted).success).toBe(true);
    for (const overrides of [
      { acceptNonAtomicHead: false },
      { expectedHeadSha: 'bad' },
      { expectedSourceBranch: '' },
      { branch: 'other' },
    ])
      expect(schema?.safeParse({ ...accepted, ...overrides }).success).toBe(false);
  });
  it('keeps cross-state pull history explicitly cache-only', () => {
    const list = contract.code.listPulls['~orpc'].inputSchema;
    const i = { repoId, state: 'all' };
    expect(list?.safeParse({ ...i, cacheOnly: true }).success).toBe(true);
    for (const bad of [i, { ...i, cacheOnly: false }, { repoId, state: 'merged', cacheOnly: true }])
      expect(list?.safeParse(bad).success).toBe(false);
  });
  it('accepts both complete object IDs and rejects abbreviated or malformed merge heads', () => {
    const merge = contract.code.merge['~orpc'].inputSchema;
    for (const length of [7, 39, 40, 41, 63, 64, 65]) {
      const value = { repoId, number: 1, method: 'squash', expectedHeadSha: 'a'.repeat(length) };
      expect(merge?.safeParse(value).success).toBe(length === 40 || length === 64);
    }
  });
  it('applies the shared ACP environment policy to every consumer and platform', async () => {
    const { allowedAcpEnvName } = await import('../security/acp-env');
    const { CONSUMER_ENV } = await import('../security/consumer-env');
    const { BASE_ENV, PLATFORM_ENV } = await import('../security/child-env');
    for (const name of [
      ...BASE_ENV,
      ...Object.values(PLATFORM_ENV).flat(),
      ...Object.values(CONSUMER_ENV).flat(),
    ]) {
      expect(allowedAcpEnvName(name), name).toBe(false);
      expect(allowedAcpEnvName(name.toLowerCase()), name).toBe(false);
    }
    expect(allowedAcpEnvName('CUSTOM_PROVIDER_AUTH')).toBe(true);
    expect(allowedAcpEnvName('a'.repeat(128))).toBe(true);
    expect(allowedAcpEnvName('a'.repeat(129))).toBe(false);
  });
  it('separates ACP installs and checks acknowledgement rows, targets and form references', () => {
    const api = contract.runtimes;
    const detect = api.detect['~orpc'].inputSchema;
    for (const kind of ['grok', 'copilot', 'acp:acp_' + ulid])
      expect(detect?.safeParse({ kind }).success, kind).toBe(true);
    for (const kind of ['acp', 'acp:' + ulid, 'acp:acp_bad'])
      expect(detect?.safeParse({ kind }).success, kind).toBe(false);
    const ack = api.acknowledgeFullAccess['~orpc'].inputSchema;
    const row = { key: 'scope', letter: 'N' };
    const input = { target: { agentId: 'agt_' + ulid }, rows: [row], ackVersion: 1 };
    expect(ack?.safeParse(input).success).toBe(true);
    expect(ack?.safeParse({ ...input, rows: [row, row] }).success).toBe(false);
    expect(ack?.safeParse({ ...input, target: { hostId: 'hst_local' } }).success).toBe(false);
    const add = api.addAcpAgent['~orpc'].inputSchema;
    const agent = { command: 'sample', args: [], name: 'Example' };
    expect(add?.safeParse({ ...agent, env: [{ key: 'VAR', value: 'raw' }] }).success).toBe(false);
    expect(
      add?.safeParse({ ...agent, env: [{ key: 'VAR', secretFormId: 'sfm_' + ulid }] }).success,
    ).toBe(true);
  });
});
