import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GitToolAction, ProjectGitTools } from '../../code';
import { migratedTestDb, type MigratedTestDb } from '../../db/testing';
import { KodaError, seededRandom } from '../../kernel';
import { createToolsModule } from '../module';
import { toolHarness } from '../testing/harness';
import { fakeSealer } from '../testing/ports';

let t: MigratedTestDb;
beforeEach(() => {
  t = migratedTestDb();
});
afterEach(() => t.close());
const signal = new AbortController().signal;
const names = [
  'git_status',
  'git_diff',
  'git_log',
  'git_show',
  'git_branch',
  'git_switch',
  'git_stash',
  'git_commit',
  'git_fetch',
  'git_pull',
  'git_push',
];
function setup() {
  const data = {
    enabled: true,
    allowed: true,
    ask: false,
    deny: false,
    runsCode: false,
    publish: false,
    unknown: false,
    changed: false,
    accountId: t.ids.next('acc'),
    effects: 0,
    beforeEffect: () => {},
    plans: [] as GitToolAction[],
    retries: [] as boolean[],
  };
  const h = toolHarness(t, {
    decide() {
      if (data.deny) return { decision: 'deny', reasonCodes: ['not_exposed'] };
      if (data.ask) return { decision: 'ask', reasonCodes: ['dangerous_command'] };
      return { decision: 'allow' };
    },
  });
  const owner: ProjectGitTools = {
    available: (ctx) => data.enabled && ctx.agentId === h.agentId && ctx.sessionId === h.sessionId,
    async prepare(action, ctx) {
      data.plans.push(action);
      const endpoint = {
        host: 'forge.invalid',
        port: 8443,
        protocol: 'https',
        digest: 'b'.repeat(64),
      } as const;
      const network = action.kind === 'fetch' || action.kind === 'pull' || action.kind === 'push';
      return {
        target: 'git ' + action.kind,
        binding: (data.changed ? 'f' : 'a').repeat(64),
        paths: 'path' in action && action.path ? [join(ctx.root, action.path)] : [],
        runsCode: data.runsCode,
        publish: data.publish,
        ...(network ? { endpoint, accountId: data.accountId } : {}),
        async perform(signal, check, retry) {
          signal.throwIfAborted();
          data.beforeEffect();
          check();
          if (network && !ctx.allowHost(endpoint)) throw new KodaError('guardrail.denied');
          data.retries.push(retry);
          if (retry) return 'already published';
          data.effects++;
          if (data.unknown) throw new KodaError('run.outcome_unknown');
          return 'simulated result';
        },
      };
    },
  };
  const m = createToolsModule({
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
  const allowHost = vi.fn(() => data.allowed);
  m.registerGit(owner, { allowHost });
  const pipeline = m.pipeline({
    log: h.session.log,
    guardrails: h.guard.guardrails,
    approvals: h.approvals.approvals,
    taint: h.taint.taint,
    killSwitch: { isEngaged: () => h.kill.engaged },
    scopes: h.scopes.scopes,
    faults: h.faults,
    random: seededRandom(1),
    sealer: fakeSealer().sealer,
  });
  const run = (tool: string, args: unknown = {}) => pipeline.run(h.call(tool, args), signal);
  const answer = async () => {
    await vi.waitFor(() => expect(h.approvals.raised).toHaveLength(1));
    const approval = h.approvals.raised[0]!;
    expect(approval.options).toEqual(['allow-once', 'deny']);
    h.approvals.answer(approval.approvalId, 'allow-once');
  };
  return { ...h, data, pipeline, registry: m.registry, allowHost, run, answer };
}
describe('Native Git tools', () => {
  it('L08 AC 1, 6: register all eleven definitions and limit discovery to coding sessions', async () => {
    const h = setup();
    const visible = ['read', 'write', 'network', 'delete', 'execute', 'publish'] as const;
    const ctx = { sessionId: h.sessionId, agentId: h.agentId, runId: h.runId, tainted: false };
    const definitions = () =>
      h.registry.definitionsFor(h.runId, visible).filter((d) => d.group === 'git');
    const selection = h.registry.sessionSelection(ctx);
    const chosen = () => selection().filter((d) => d.group === 'git');
    expect(
      definitions()
        .map((d) => d.name)
        .sort(),
    ).toEqual([...names].sort());
    expect(chosen()).toHaveLength(11);
    expect(h.registry.discover(ctx).filter((d) => d.group === 'git' && d.deferred)).toHaveLength(0);
    expect(h.registry.spec('git_push')?.listedClasses).toEqual([
      'write',
      'network',
      'delete',
      'publish',
    ]);
    h.data.enabled = false;
    expect(definitions()).toHaveLength(0);
    expect(chosen()).toHaveLength(0);
    expect((await h.run('git_status')).errorCode).toBe('tool.unavailable');
    expect(h.data.plans).toHaveLength(0);
  });
  it('L08 AC 23, 29: strict inputs fail before preparation, defaults never become executable options', async () => {
    const h = setup();
    for (const [tool, args] of [
      ['git_show', {}],
      ['git_status', { cwd: '/tmp' }],
      ['git_commit', { message: 'x', paths: ['a'], all: true }],
      ['git_stash', { action: 'drop' }],
      ['git_log', { limit: 201 }],
      ['git_log', { limit: 0 }],
      ['git_fetch', { repoId: 'other' }],
      ['git_push', { force: 1 }],
    ] as const)
      expect((await h.run(tool, args)).errorCode).toBe('tool.invalid_input');
    expect((await h.run('git_commit', { message: 'secret://example' })).errorCode).toBe(
      'tool.secret_ref_not_accepted',
    );
    expect(h.data.plans).toHaveLength(0);
    expect((await h.run('git_log', { path: 'named' })).errorCode).toBeNull();
    expect(h.data.plans.at(-1)).toMatchObject({ kind: 'log', limit: 20, path: 'named' });
    expect(h.guard.inputs.at(-1)?.facts?.paths).toEqual([
      { path: join(h.scopes.root, 'named'), access: 'read' },
    ]);
    expect(h.taint.untrusted.at(-1)?.source).toBe('git_log');
    await h.run('git_branch', { name: 'side', from: 'HEAD' });
    expect(h.guard.inputs.at(-1)?.facts?.paths).toEqual([]);
    await h.run('git_commit', { message: 'test' });
    expect(h.data.plans.at(-1)).toMatchObject({ kind: 'commit', runHooks: true });
  });
  it('L08 AC 20, 23, 42: evaluate actual permissions and process classes, with one-use answers for hook skips', async () => {
    const h = setup();
    h.data.ask = true;
    const call = h.call('git_commit', { message: 'test', run_hooks: false });
    const task = h.pipeline.run(call, signal);
    const duplicate = h.pipeline.run(call, signal);
    await expect(
      h.pipeline.run({ ...call, args: { message: 'different' } }, signal),
    ).rejects.toMatchObject({ code: 'run.invalid_transition' });
    await h.answer();
    expect(await task).toEqual(await duplicate);
    expect(h.data.effects).toBe(1);
    expect(h.guard.inputs.at(-1)?.facts?.git).toMatchObject({ skipHooks: true });
    expect(h.guard.inputs.at(-1)?.classes).toEqual(['write']);
    await h.pipeline.run(call, signal);
    expect(h.data.effects).toBe(1);
    h.data.ask = false;
    h.data.runsCode = true;
    for (const [tool, args] of [
      ['git_commit', { message: 'with hooks' }],
      ['git_pull', {}],
      ['git_stash', { action: 'pop' }],
    ] as const) {
      const next = h.call(tool, args);
      expect((await h.pipeline.run(next, signal)).status).toBe('done');
      expect(h.guard.inputs.at(-1)?.classes).toContain('execute');
      expect(h.row(next.stepId)?.unknown_class).toBe(1);
    }
  });
  it('L09 AC 27 / L08 AC 23: recheck scoped host permission with the exact port and policy classes', async () => {
    const h = setup();
    h.data.publish = true;
    h.data.allowed = false;
    const denied = await h.run('git_push', { force: true, set_upstream: true });
    expect(denied.errorCode).toBe('guardrail.denied');
    expect(h.data.effects).toBe(0);
    expect(h.allowHost).toHaveBeenCalledWith({
      runId: h.runId,
      agentId: h.agentId,
      host: 'forge.invalid',
      port: 8443,
    });
    expect(h.guard.inputs.at(-1)?.classes).toEqual(
      expect.arrayContaining(['write', 'network', 'delete', 'publish']),
    );
    expect(h.guard.inputs.at(-1)?.facts).toMatchObject({
      urls: ['https://forge.invalid:8443/'],
      git: { force: true },
    });
    expect(h.data.plans.at(-1)).toMatchObject({ kind: 'push', setUpstream: true });
    h.data.deny = true;
    h.data.allowed = true;
    expect((await h.run('git_fetch')).status).toBe('denied');
    expect(h.data.effects).toBe(0);
  });
  it('L08 AC 21 / L20 AC 8: reconcile an uncertain feature push once with the same approved binding', async () => {
    const h = setup();
    const call = h.call('git_push', { branch: 'feature' });
    h.data.unknown = true;
    expect((await h.pipeline.run(call, signal)).status).toBe('unknown');
    expect(h.guard.inputs[0]?.classes).toEqual(expect.arrayContaining(['write', 'network']));
    expect(h.guard.inputs[0]?.classes).not.toContain('publish');
    expect(h.row(call.stepId)?.unknown_class).toBe(1);
    expect(h.approvals.raised[0]?.options).toEqual(['happened', 'run_again', 'skip']);
    expect(h.pipeline.replayArgs(call.stepId)).toMatchObject({
      kind: 'ok',
      binding: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect((await h.pipeline.run(call, signal)).status).toBe('unknown');
    h.data.changed = true;
    expect((await h.pipeline.runAgain(call, signal)).status).toBe('unknown');
    h.data.changed = false;
    expect((await h.pipeline.runAgain(call, signal)).status).toBe('done');
    expect(h.data.effects).toBe(1);
    expect(h.data.retries).toEqual([false, true]);
  });
  it('L08 AC 21 / L20 AC 25: changed approvals and expired approvals with stale replay data cannot dispatch', async () => {
    const h = setup();
    h.data.ask = true;
    const call = h.call('git_commit', { message: 'review me' });
    const task = h.pipeline.run(call, signal);
    await vi.waitFor(() => expect(h.approvals.raised).toHaveLength(1));
    const exact = h.pipeline.replayArgs(call.stepId);
    if (exact.kind !== 'ok') throw new Error('missing binding');
    h.data.changed = true;
    await h.answer();
    expect((await task).errorCode).toBe('code.hash_stale');
    const next = h.call('git_commit', call.args);
    const retry = { from: call.stepId, stepId: next.stepId, binding: exact.binding };
    expect((await h.pipeline.run({ ...next, retry }, signal)).errorCode).toBe('code.hash_stale');
    expect(h.data.effects).toBe(0);
  });
});

it('L08 AC 3, 21: a crash after Git accepts a push cannot issue a second push on recovery', async () => {
  const h = setup();
  const request = h.call('git_push', { branch: 'working' });
  const crash = vi.spyOn(h.faults, 'hit').mockImplementation((point) => {
    if (point === 'tool.beforeFinished') throw new Error('lost receipt');
  });
  await expect(h.pipeline.run(request, signal)).rejects.toThrow('lost receipt');
  crash.mockRestore();
  expect(h.data.effects).toBe(1);
  expect(h.pipeline.recoverInterrupted()).toEqual([{ stepId: request.stepId, status: 'unknown' }]);
  expect(h.data.retries).toEqual([false]);
  expect((await h.pipeline.runAgain(request, signal)).status).toBe('done');
  expect(h.data.retries).toEqual([false, true]);
  expect(h.data.effects).toBe(1);
});

it('L08 AC 46: an override or tool revocation during approval cannot reuse a previous decision', async () => {
  const h = setup();
  h.data.ask = true;
  const call = h.call('git_commit', { message: 'pending' });
  const task = h.pipeline.run(call, signal);
  await vi.waitFor(() => expect(h.approvals.raised).toHaveLength(1));
  h.covered.overlays.set('git_commit', { enabled: '0' });
  await h.answer();
  expect((await task).errorCode).toBe('tool.unavailable');
  expect(h.data.effects).toBe(0);
});

it('L08 AC 23, 46: an owner checks live policy, availability and the kill switch before its effect', async () => {
  const h = setup();
  h.data.beforeEffect = () => {
    h.data.deny = true;
  };
  expect((await h.run('git_pull')).errorCode).toBe('guardrail.denied');
  h.data.deny = false;
  h.data.beforeEffect = () => {
    h.data.enabled = false;
  };
  expect((await h.run('git_pull')).errorCode).toBe('tool.unavailable');
  h.data.enabled = true;
  h.data.beforeEffect = () => {
    h.kill.engaged = true;
  };
  expect((await h.run('git_pull')).errorCode).toBe('guardrail.killed');
  expect(h.data.effects).toBe(0);
});

it('L08 AC 18, 23: link a transfer to the selected HTTPS account and emit that id on completion', async () => {
  const h = setup();
  const call = h.call('git_fetch', {});
  expect((await h.pipeline.run(call, signal)).status).toBe('done');
  expect(h.row(call.stepId)).toMatchObject({ integration_account_id: h.data.accountId });
  expect(h.session.events(h.sessionId).at(-1)?.payload).toMatchObject({
    integrationAccountId: h.data.accountId,
  });
  const local = h.call('git_status', {});
  await h.pipeline.run(local, signal);
  expect(h.row(local.stepId)).toMatchObject({ integration_account_id: null });
});

it('L08 AC 22: resume an approved Git call with sealed arguments and restrict its receipt to the same caller', async () => {
  const h = setup();
  h.data.ask = true;
  const call = h.call('git_commit', { message: 'sealed input' });
  const first = new AbortController();
  const task = h.pipeline.run(call, first.signal);
  await vi.waitFor(() => expect(h.approvals.raised).toHaveLength(1));
  first.abort('quit');
  expect((await task).status).toBe('awaiting_approval');
  expect(h.pipeline.recoverInterrupted()).toEqual([]);
  const resumed = h.pipeline.run({ ...call, args: { truncated: true } }, signal);
  await h.answer();
  expect((await resumed).status).toBe('done');
  expect(h.data.plans.at(-1)).toMatchObject({ kind: 'commit', message: 'sealed input' });
  expect(h.data.effects).toBe(1);
  await expect(
    h.pipeline.run({ ...call, agentId: t.ids.next('agt') }, signal),
  ).rejects.toMatchObject({ code: 'run.invalid_transition' });
  await expect(h.pipeline.run({ ...call, toolName: 'read_file' }, signal)).rejects.toMatchObject({
    code: 'run.invalid_transition',
  });
  expect(h.data.effects).toBe(1);
});
