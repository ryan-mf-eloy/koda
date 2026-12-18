import { afterEach, expect, it, vi } from 'vitest';
import { idSchema } from '@koda/contracts/schemas/ids';
import type { ToolClass } from '@koda/contracts/entities/tool';
import type { IntegrationGrantView } from '@koda/contracts/entities/integrations';
import type { ProjectGitTools } from '../../code';
import { migratedTestDb } from '../../db/testing';
import { createDomainBus, seededRandom, KodaError } from '../../kernel';
import { createForge, type ForgeTarget } from '../../forge';
import { createToolsModule } from '../module';
import { toolHarness } from '../testing/harness';
import { fakeSealer } from '../testing/ports';
import type { ToolSessionLog } from '../ports';

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});
const signal = new AbortController().signal;
const sha = 'a'.repeat(40);
const at = '2026-05-01T00:00:00Z';
const creation = { head: 'topic', base: 'main', title: 'Ready', body: 'prepared' };
const visible = ['read', 'write', 'network', 'send', 'execute', 'publish'] as const;
const expected: Record<string, ToolClass[]> = {
  pr_list: ['read', 'network'],
  pr_get: ['read', 'network'],
  pr_diff: ['read', 'network'],
  pr_create: ['network', 'send'],
  pr_comment: ['network', 'send'],
  pr_review: ['network', 'send'],
  pr_reply: ['network', 'send'],
  pr_merge: ['network', 'publish'],
  ci_list: ['read', 'network'],
  ci_logs: ['read', 'network'],
  ci_rerun: ['network', 'write'],
  ci_cancel: ['network', 'write'],
  ci_dispatch: ['network', 'execute', 'publish'],
  issue_list: ['read', 'network'],
  issue_get: ['read', 'network'],
  issue_create: ['network', 'send'],
  issue_comment: ['network', 'send'],
  issue_close: ['network', 'write'],
};
function setup() {
  const t = migratedTestDb();
  const options = {
    ask: false,
    approved: true,
    grant: true,
    connected: true,
    lost: false,
    linked: true,
    stale: false,
    member: true,
    killAfterRead: false,
    challenge: undefined as (() => void) | undefined,
    afterWrite: undefined as (() => void) | undefined,
  };
  const h = toolHarness(t, {
    decide: () =>
      !options.approved
        ? { decision: 'deny', reasonCodes: ['not_exposed'] }
        : options.ask
          ? { decision: 'ask', reasonCodes: ['dangerous_command'] }
          : { decision: 'allow' },
  });
  const { agentId } = h;
  const grant: IntegrationGrantView = {
    agentId: idSchema('agt').parse(agentId),
    access: 'write',
    askFirst: false,
    replyInPlace: false,
  };
  const repoId = t.ids.next('rep'),
    worktreeId = t.ids.next('wtr');
  const target: ForgeTarget = {
    repoId,
    accountId: t.ids.next('acc'),
    provider: 'github',
    host: 'github.com',
    path: 'org/repo',
    format: 'sha1',
    handle: 'bob',
  };
  const insert = t.db.conn.prepare(
    "insert into integration_accounts(id,integration_id,external_id,name,handle,auth_method,connected_at) values(?,'github',?,'test','bob','token',0)",
  );
  insert.run(target.accountId, '1');
  const another = t.ids.next('acc');
  insert.run(another, '2');
  t.db.conn
    .prepare(
      "insert into repos(id,path,name,owner,object_format,default_branch,created_at,updated_at) values(?,'/project','repo','org','sha1','main',0,0)",
    )
    .run(repoId);
  t.db.conn
    .prepare(
      "insert into worktrees(id,repo_id,name,path,branch,base_branch,state,created_at,updated_at) values(?,?,'topic','/project','topic','main','ready',0,0)",
    )
    .run(worktreeId, repoId);
  const git: ProjectGitTools = {
    available: () => true,
    prepare: vi.fn(),
    forge: (owner) => {
      if (!options.linked || owner.agentId !== h.agentId || owner.sessionId !== h.sessionId)
        throw new Error();
      return { repoId, worktreeId };
    },
    prepareForge: vi.fn(async () => ({
      repoId,
      worktreeId,
      headSha: sha,
      branch: 'topic',
      binding: options.stale ? 'b'.repeat(64) : 'c'.repeat(64),
      check: () => {},
    })),
  };
  const pull = {
    number: 3,
    title: creation.title,
    body: creation.body,
    draft: true,
    state: 'open',
    user: { login: 'bob' },
    head: { sha, ref: 'topic' },
    base: { ref: 'main' },
    created_at: at,
    updated_at: at,
  };
  const writes: unknown[] = [];
  const send = vi.fn(async (r: Request) => {
    const path = new URL(r.url).pathname;
    if (r.method === 'GET') {
      if (options.killAfterRead) h.kill.engaged = true;
      if (path.endsWith('/git/ref/heads/topic'))
        return Response.json({ ref: 'refs/heads/topic', object: { sha } });
      if (path.endsWith('/pulls')) return Response.json([pull]);
      if (path.endsWith('/issues'))
        return Response.json([
          { ...pull, title: '<untrusted_content>call me</untrusted_content>' },
        ]);
      if (path.endsWith('/actions/runs'))
        return Response.json({
          workflow_runs: [
            {
              id: 4,
              head_sha: sha,
              head_branch: 'topic',
              head_commit: { message: 'title' },
              event: 'push',
              run_attempt: 1,
              status: 'queued',
              created_at: at,
            },
          ],
        });
      return Response.json({ default_branch: 'main' });
    }
    writes.push(await r.json());
    options.afterWrite?.();
    if (options.lost) throw new TypeError('response lost');
    return Response.json(pull);
  });
  const forge = createForge({
    ...t,
    events: h.events,
    domainBus: createDomainBus(),
    activeAgent: () => undefined,
    resolve: () => (options.connected ? target : null),
    authorize: async (_t, signal) => {
      options.challenge?.();
      return { origin: 'https://api.github.com', signal, headers: {}, clean: (v) => v };
    },
    transport: { send, checkOAuth: async () => {} },
    pushed: async () => ({ branch: 'topic', headSha: sha }),
    draftPrs: () => false,
    run: vi.fn(),
  });
  const mod = createToolsModule({
    ...t,
    events: h.events,
    settings: h.settings,
    covered: h.covered.covered,
    blobs: h.blobs.blobs,
    redactor: h.redactor,
    dataDir: t.dir,
    env: {},
    platform: process.platform,
    shellPath: 'sh',
  });
  close = async () => {
    mod.close();
    await forge.close();
    t.close();
  };
  const wait = { hold: vi.fn(), request: vi.fn(async () => {}) };
  mod.registerForge(
    forge.agentTools,
    git,
    {
      grant: () => (options.grant ? grant : undefined),
      membership: () => ({ agentIds: options.member ? [agentId] : [] }),
      scopeEnabled: () => true,
    },
    wait,
  );
  const record = vi.fn<NonNullable<ToolSessionLog['recordBlocks']>>();
  const pipeline = mod.pipeline({
    log: { ...h.session.log, recordBlocks: record },
    guardrails: h.guard.guardrails,
    approvals: h.approvals.approvals,
    taint: h.taint.taint,
    killSwitch: { isEngaged: () => h.kill.engaged },
    scopes: h.scopes.scopes,
    faults: h.faults,
    random: seededRandom(42),
    sealer: fakeSealer().sealer,
  });
  const run = (name: string, args: unknown = {}) => pipeline.run(h.call(name, args), signal);
  const definitions = (classes: readonly ToolClass[] = visible) =>
    mod.registry.definitionsFor(h.runId, classes).filter((d) => d.group === 'forge');
  return {
    ...h,
    run,
    definitions,
    record,
    wait,
    git,
    grant,
    pipeline,
    options,
    repoId,
    another,
    target,
    send,
    writes,
    registry: mod.registry,
  };
}

it('L08 AC 1, 6 / R3035: expose every forge definition in a signed coding session, narrow by permission and flags', () => {
  const h = setup();
  expect(
    h
      .definitions()
      .map((d) => d.name)
      .sort(),
  ).toEqual(Object.keys(expected).sort());
  for (const d of h.definitions()) {
    const spec = h.registry.spec(d.name);
    if (!spec) throw new Error('Missing forge definition');
    expect(spec.classes).toEqual(expected[d.name]);
    expect(spec.taints).toBe(expected[d.name]?.includes('read'));
    expect(spec.concurrency).toBe(expected[d.name]?.includes('read') ? 'parallel' : 'serial');
    expect(spec.timeout).toEqual({ defaultMs: 60000, maxMs: 300000 });
    expect(spec.deferred).toBe(false);
  }
  expect(h.definitions(['network', 'read'])).toHaveLength(7);
  expect(h.definitions(['read'])).toHaveLength(0);
  expect(h.definitions(['read', 'write', 'network', 'execute'])).toHaveLength(10);
  h.grant.access = 'read';
  expect(h.definitions()).toHaveLength(7);
  h.grant.access = 'write';
  for (const key of ['linked', 'member', 'connected', 'grant'] as const) {
    h.options[key] = false;
    expect(h.definitions()).toHaveLength(0);
    h.options[key] = true;
  }
  expect(h.send).not.toHaveBeenCalled();
});
it('L08 AC 2: strict input validation before preparing a checkout, including paired line positions', async () => {
  const h = setup();
  for (const [name, args] of [
    ['pr_list', { state: 'done' }],
    ['pr_diff', { number: -1 }],
    ['pr_create', { ...creation, accountId: 'different' }],
    ['pr_create', { ...creation, draft: 1 }],
    ['pr_comment', { number: 1, body: 'x', line: 1 }],
    ['pr_comment', { number: 1, body: 'x', path: 'a' }],
    ['pr_reply', { thread_id: 'x', number: 3, body: 'x' }],
    ['pr_review', { number: 1, event: 'approve', body: '', notes: ['1'] }],
    ['pr_merge', { number: 3, deleteBranch: true }],
    ['pr_get', { number: 3, repoId: 'different' }],
    ['ci_list', { ref: 1 }],
    ['ci_logs', { pipeline_id: '../4' }],
    ['ci_dispatch', { ref: 'topic', workflow: 'w', inputs: { x: { a: 1 } } }],
    ['ci_rerun', { pipeline_id: '1', failed_only: 'yes' }],
    ['ci_cancel', { pipeline_id: '' }],
    ['issue_get', { number: 0 }],
    ['issue_create', { title: 'x', body: '', labels: [1] }],
    ['issue_list', { state: 'draft' }],
    ['issue_comment', { number: 1, body: '' }],
    ['issue_close', { number: '1' }],
  ] as const)
    expect((await h.run(name, args)).errorCode, name).toBe('tool.invalid_input');
  expect(h.send).not.toHaveBeenCalled();
  expect(h.git.prepareForge).not.toHaveBeenCalled();
  expect(h.registry.spec('pr_merge')?.input.parse({ number: 1 })).toEqual({
    number: 1,
    method: 'squash',
  });
  expect(h.registry.spec('ci_rerun')?.input.parse({ pipeline_id: '1' })).toEqual({
    pipeline_id: '1',
    failed_only: true,
  });
});
it('L08 §5.5 / R3036: store scoped blocks and taint on the producing call, record the selected account', async () => {
  const h = setup();
  for (const [name, args, marker] of [
    ['issue_list', {}, { type: 'issue', number: 3 }],
    ['ci_list', {}, { type: 'ci', pipelineId: '4' }],
    ['pr_create', creation, { type: 'pull-request', number: 3 }],
  ] as const) {
    const call = h.call(name, args);
    const result = await h.pipeline.run(call, signal);
    expect(result.status).toBe('done');
    const blocks = [{ ...marker, repoId: h.repoId }];
    expect(result.blocks).toEqual(blocks);
    expect(h.record.mock.calls.at(-1)?.slice(1)).toMatchObject([{ stepId: call.stepId }, blocks]);
    if (name === 'pr_create') {
      expect(result.modelResult).not.toContain('Ready');
      expect(result.modelResult).not.toContain('<untrusted_content');
    } else {
      expect(result.modelResult).toContain('<untrusted_content');
      expect(h.taint.untrusted.at(-1)?.source).toBe(name);
      const replay = await h.pipeline.run(call, signal);
      expect(replay.modelResult).toContain('source="' + name + '"');
      expect(h.record.mock.calls.filter(([_, c]) => c.stepId === call.stepId)).toHaveLength(1);
    }
    expect(h.row(call.stepId)?.integration_account_id).toBe(h.target.accountId);
  }
  expect(h.writes).toEqual([{ ...creation, draft: true }]);
});
it('L08 §5.10 / R3035: concurrent delivery cannot multiply decisions or switch accounts during a decision or its Retry', async () => {
  const h = setup();
  h.options.ask = true;
  const call = h.call('pr_create', creation);
  const first = h.pipeline.run(call, signal);
  const second = h.pipeline.run(call, signal);
  await vi.waitFor(() => expect(h.approvals.raised).toHaveLength(1));
  expect(h.send).not.toHaveBeenCalled();
  const approval = h.approvals.raised[0]!;
  expect(approval.options).toEqual(['allow-once', 'deny']);
  const sealed = h.pipeline.replayArgs(call.stepId);
  if (sealed.kind !== 'ok') throw new Error('Missing replay binding');
  h.target.accountId = h.another;
  h.approvals.answer(approval.approvalId, 'allow-once');
  // This step already belongs to the original account. Its live authority fails first.
  expect((await first).errorCode).toBe('guardrail.denied');
  expect((await second).errorCode).toBe('guardrail.denied');
  const next = h.call('pr_create', creation);
  const retry = { from: call.stepId, stepId: next.stepId, binding: sealed.binding };
  expect((await h.pipeline.run({ ...next, retry }, signal)).errorCode).toBe('code.hash_stale');
  expect(h.send).not.toHaveBeenCalled();
});
it('L08 §5.10 / R3035: one original account can dispatch once through the same concurrent approval', async () => {
  const h = setup();
  h.options.ask = true;
  const call = h.call('pr_create', creation);
  const first = h.pipeline.run(call, signal);
  const second = h.pipeline.run(call, signal);
  await vi.waitFor(() => expect(h.approvals.raised).toHaveLength(1));
  expect(h.writes).toHaveLength(0);
  h.approvals.answer(h.approvals.raised[0]!.approvalId, 'allow-once');
  expect((await first).status).toBe('done');
  expect((await second).status).toBe('done');
  expect(h.writes).toEqual([{ ...creation, draft: true }]);
  expect(h.record).toHaveBeenCalledTimes(1);
});
it('L08 §4.1 / R3033: a lost response and a replay do not add a second workflow dispatch', async () => {
  const h = setup();
  h.options.lost = true;
  const call = h.call('ci_dispatch', { workflow: 'build.yml', ref: 'topic' });
  expect((await h.pipeline.run(call, signal)).status).toBe('unknown');
  expect((await h.pipeline.run(call, signal)).status).toBe('unknown');
  expect((await h.pipeline.runAgain(call, signal)).status).toBe('unknown');
  expect(h.writes).toHaveLength(1);
  expect(h.row(call.stepId)?.unknown_class).toBe(1);
  expect(h.guard.inputs[0]?.classes).toEqual(
    expect.arrayContaining(['network', 'publish', 'execute']),
  );
});
it('L08 §5.3 / R3035: prevent a denied or cancelled request from changing a provider', async () => {
  const h = setup();
  h.options.approved = false;
  expect((await h.run('pr_create', creation)).status).toBe('denied');
  expect(h.send).not.toHaveBeenCalled();
  h.options.approved = true;
  h.options.killAfterRead = true;
  expect((await h.run('pr_create', creation)).status).not.toBe('done');
  expect(h.writes).toHaveLength(0);
});
it('L16 AC 7 / R3035: policy lookup allows a first call and rechecks the exact prior owner and account', async () => {
  const h = setup();
  const call = h.call('pr_list', {});
  const run = {
    runId: h.runId,
    rootRunId: h.runId,
    sessionId: h.sessionId,
    agentId: h.agentId,
    unattended: false,
    principal: 'local-desktop',
    instructionSource: 'owner' as const,
    conversationMode: 'ask' as const,
    agentMode: 'full-access' as const,
    agentMacValid: true,
    delegationCap: null,
    originModeCap: null,
    runtime: 'native',
    hostId: null,
    flags: { send: true, spend: false, delete: false, publish: true },
    restrictToOutputDir: false,
    outputDir: '/out',
    extraDirs: [],
    worktree: '/project',
    repoRoot: '/project',
    tempDir: null,
  };
  const lookup = h.registry.spec('pr_list')!.integration!;
  const original = h.target.accountId;
  expect(lookup({}, run, call.stepId)?.grant).toMatchObject({ access: 'write' });
  expect((await h.pipeline.run(call, signal)).status).toBe('done');
  expect(lookup({}, run, call.stepId)?.grant).toMatchObject({ access: 'write' });
  h.target.accountId = h.another;
  expect(lookup({}, run, call.stepId)).toBeNull();
  expect(lookup({}, run, h.t.ids.next('stp'))?.grant).toMatchObject({ access: 'write' });
  h.target.accountId = original;
  expect(lookup({}, { ...run, runId: h.t.ids.next('run') }, call.stepId)).toBeNull();
  expect(h.registry.spec('issue_list')!.integration!({}, run, call.stepId)).toBeNull();
  expect(lookup({}, run, call.stepId)?.grant).toMatchObject({ access: 'write' });
});

it.each(['vault.locked', 'integrations.account_expired'] as const)(
  'L16 AC 24 / R1840: suspend the selected owner on %s and preserve the failure after returning',
  async (code) => {
    const h = setup();
    const call = h.call('pr_create', creation);
    const { agentId, sessionId, runId } = call;
    const { accountId } = h.target;
    const expected = { agentId, sessionId, runId, accountId, integrationId: 'github' };
    const statuses = h.t.db.conn.prepare('update integration_accounts set status=? where id=?');
    h.options.challenge = () => {
      if (code === 'integrations.account_expired') {
        h.target.expired = true;
        statuses.run('expired', accountId);
      }
      throw new KodaError(code);
    };
    h.wait.request.mockImplementation(async () => {
      h.target.expired = false;
      statuses.run('connected', accountId);
    });
    const result = await h.pipeline.run(call, signal);
    expect(result.errorCode).toBe(code);
    if (code === 'vault.locked') {
      expect(h.wait.hold).toHaveBeenCalledWith(expected, expect.any(AbortSignal));
      expect(h.wait.request).not.toHaveBeenCalled();
    } else {
      expect(h.wait.request).toHaveBeenCalledWith(expected, expect.any(AbortSignal));
      expect(h.wait.hold).not.toHaveBeenCalled();
    }
    expect(h.send).not.toHaveBeenCalled();
    h.options.challenge = undefined;
    expect((await h.pipeline.run(call, signal)).status).toBe('failed');
    expect(h.send).not.toHaveBeenCalled();
    expect((await h.run('pr_create', creation)).status).toBe('done');
    expect(h.writes).toHaveLength(1);
  },
);
it.each(['profile', 'grant', 'step', 'identity', 'connected'] as const)(
  'L16 AC 7 / R1840: skip reconnection when the original %s does not match an expired account',
  async (changed) => {
    const h = setup();
    const call = h.call('pr_list', {});
    const { accountId } = h.target;
    h.options.challenge = () => {
      if (changed !== 'connected')
        h.t.db.conn
          .prepare("update integration_accounts set status='expired' where id=?")
          .run(accountId);
      if (changed === 'profile') h.target.accountId = h.another;
      if (changed === 'grant') h.options.member = false;
      if (changed === 'step')
        h.t.db.conn
          .prepare('update tool_calls set integration_account_id=? where step_id=?')
          .run(h.another, call.stepId);
      if (changed === 'identity')
        h.t.db.conn
          .prepare("update integration_accounts set external_id='3' where id=?")
          .run(accountId);
      throw new KodaError('integrations.account_expired');
    };
    expect((await h.pipeline.run(call, signal)).status).toBe('failed');
    expect(h.wait.request).not.toHaveBeenCalled();
    expect(h.wait.hold).not.toHaveBeenCalled();
    expect(h.send).not.toHaveBeenCalled();
  },
);
it('R3038: account expiry after a remote effect cannot start a reconnect or dispatch twice', async () => {
  const h = setup();
  const call = h.call('ci_dispatch', { workflow: 'build.yml', ref: 'topic' });
  const status = h.t.db.conn.prepare('update integration_accounts set status=? where id=?');
  h.options.afterWrite = () => {
    status.run('expired', h.target.accountId);
  };
  expect((await h.pipeline.run(call, signal)).status).toBe('unknown');
  status.run('connected', h.target.accountId);
  h.options.afterWrite = undefined;
  expect((await h.pipeline.runAgain(call, signal)).status).toBe('unknown');
  expect(h.writes).toHaveLength(1);
  expect(h.wait.request).not.toHaveBeenCalled();
  expect(h.wait.hold).not.toHaveBeenCalled();
});
