import { readdir } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { expect, it, vi, onTestFinished } from 'vitest';
import * as runtimeApi from '../../runtimes';
import { config, liveFixture, list, call } from '../../../../test/fixtures/m6-bridge';

it('L05 AC 19, 20: discovery may precede a turn but no operation can, and a resumed process gets a fresh grant', async () => {
  const { rt, start, turn, peers, spawn, invoke, active } = await liveFixture();
  const h = await rt.start(start);
  const args = config(peers[0].out);
  const path = args.at(-1) ?? '';
  expect(args.slice(0, 2)).toEqual(['mcp', '--port']);
  expect(args.at(-2)).toBe('--token-file');
  if (process.platform !== 'win32') expect(statSync(path).mode & 0o777).toBe(0o600);
  expect(Object.keys(spawn.mock.calls[0]?.[1].env ?? {})).not.toContain('KODA_BRIDGE_TOKEN');
  expect((await invoke(args, list)).data).toContain('read_file');
  expect((await invoke(args, call('read_file', { path: 'missing' }))).data).toContain(
    '"isError":true',
  );
  await rt.send(h, turn);
  expect((await invoke(args, list)).data).toContain('read_file');
  expect(active).toHaveBeenCalledWith(start, turn, peers[0].proc.pid);
  peers[0].exit();
  await vi.waitFor(() => expect(existsSync(path)).toBe(false));
  await rt.resume(h);
  const next = config(peers[1].out);
  expect(next.at(-1)).not.toBe(path);
  expect((await invoke(args, list)).data).not.toContain('read_file');
  await rt.dispose(h);
  expect(existsSync(next.at(-1) ?? '')).toBe(false);
});
it('L05 §5.6: a removed helper cannot be reused after its first session', async () => {
  const { rt, start, turn, spawn, peers, helper } = await liveFixture();
  expect(helper).not.toHaveBeenCalled();
  const h = await rt.start(start);
  expect(helper).toHaveBeenCalledTimes(1);
  const grant = config(peers[0].out).at(-1);
  if (!grant) throw new Error('Missing bridge grant');
  await rt.send(h, turn);
  peers[0].exit();
  await vi.waitFor(() => expect(existsSync(grant)).toBe(false));
  helper.mockReturnValue(undefined);
  await expect(rt.resume(h)).rejects.toMatchObject({ code: 'runtime.helper_unavailable' });
  expect(helper).toHaveBeenCalledTimes(2);
  expect(spawn).toHaveBeenCalledTimes(1);
});

it('L05 §5.6: refuses an unavailable helper before spawn', async () => {
  const { rt, start, spawn } = await liveFixture('codex', { withoutHelper: true });
  await expect(rt.start(start)).rejects.toMatchObject({ code: 'runtime.helper_unavailable' });
  expect(spawn).not.toHaveBeenCalled();
});

it('L05 AC 27, 41: a real approval survives the decision deadline and closes only on a matching CLI result', async () => {
  const {
    rt,
    start,
    turn,
    t,
    peers: [p],
    answer,
    bridge,
  } = await liveFixture('codex', { execute: true });
  const h = await rt.start(start);
  await rt.send(h, turn);
  const params = {
    threadId: 'T',
    turnId: 'turn',
    itemId: 'command-1',
    command: 'printf local',
    cwd: start.cwd,
  };
  const req = { id: 55, method: 'item/commandExecution/requestApproval', params };
  p.emit(req);
  await t.waitForRun(turn.runId, 'waiting_approval');
  t.clock.advance(11_000);
  const approval = await answer();
  expect(approval.classes).toContain('execute');
  expect(approval.details.noSandbox).toBe(true);
  expect(approval.details.rows.map((row) => row.labelKey)).not.toContain('approval.flag.noSandbox');
  await vi.waitFor(() => expect(p.out).toContainEqual({ id: 55, result: { decision: 'accept' } }));
  const row = () =>
    t.db
      .prepare('select executor,status,args_json,provider_call_id from tool_calls where step_id=?')
      .get(approval.stepId);
  expect(row()).toMatchObject({
    executor: 'runtime',
    status: 'running',
    args_json: '{}',
    provider_call_id: expect.stringMatching(/^[0-9a-f]{64}$/),
  });
  expect(
    t.db
      .prepare('select decision,approval_id from guardrail_decisions where step_id=?')
      .get(approval.stepId),
  ).toMatchObject({ decision: 'ask', approval_id: approval.id });
  p.emit({
    method: 'item/completed',
    params: {
      ...params,
      turnId: 'another',
      item: { type: 'commandExecution', id: params.itemId, status: 'completed' },
    },
  });
  expect(row()).toMatchObject({ status: 'running' });
  p.emit({
    method: 'item/completed',
    params: {
      ...params,
      item: { type: 'commandExecution', id: params.itemId, status: 'completed' },
    },
  });
  await vi.waitFor(() => expect(row()).toMatchObject({ status: 'done' }));
  expect(bridge.hasMediated(turn.runId, params.itemId)).toBe(true);
  bridge.releaseMediated({ ...turn });
  expect(bridge.hasMediated(turn.runId, params.itemId)).toBe(true);
  bridge.releaseMediated(turn);
  expect(bridge.hasMediated(turn.runId, params.itemId)).toBe(false);
});

it('L05 AC 41: grant revocation cancels the exact pending callback and rejects a late answer', async () => {
  const {
    rt,
    start,
    turn,
    k,
    t,
    peers: [p],
    active,
    pending,
  } = await liveFixture('codex', { execute: true });
  const h = await rt.start(start);
  await rt.send(h, turn);
  const params = {
    threadId: 'T',
    turnId: 'turn',
    itemId: 'command-1',
    command: 'printf local',
    cwd: start.cwd,
  };
  p.emit({ id: 50, method: 'item/commandExecution/requestApproval', params });
  await t.waitForRun(turn.runId, 'waiting_approval');
  const approval = await pending();
  if (!approval) throw new Error('Missing permission');
  active.mockReturnValue(false);
  k.db.write((tx) =>
    k.feed.append(tx, [{ topic: 'guardrails', entityId: null, op: 'invalidate' }]),
  );
  await vi.waitFor(() => expect(p.out).toContainEqual({ id: 50, result: { decision: 'decline' } }));
  expect(await pending()).toBeUndefined();
  await expect(
    t.client.approvals.answer({ approvalId: approval.id, answer: 'allow-once' }),
  ).rejects.toMatchObject({ code: 'approval.already_resolved' });
  expect(
    t.db.prepare('select status from tool_calls where step_id=?').get(approval.stepId),
  ).toMatchObject({ status: 'denied' });
});

it('L05 §5.6, L08 AC 15: Codex user input stays with its asking turn, including after local interruption', async () => {
  const {
    rt,
    start,
    turn,
    t,
    peers: [p],
    answerForm,
  } = await liveFixture();
  const h = await rt.start(start);
  await rt.send(h, turn);
  const request = {
    method: 'item/tool/requestUserInput',
    params: {
      threadId: 'T',
      turnId: 'turn',
      questions: [
        {
          id: 'choice',
          question: 'Pick a colour',
          options: [{ label: 'Blue' }, { label: 'Green' }],
        },
      ],
    },
  };
  p.emit({ ...request, id: 41 });
  await answerForm({ q0: 'Blue' });
  await vi.waitFor(() =>
    expect(p.out).toContainEqual({
      id: 41,
      result: { answers: { choice: { answers: ['Blue'] } } },
    }),
  );
  p.emit({ ...request, id: 42 });
  await t.waitForRun(turn.runId, 'waiting_input');
  await rt.interrupt(h, 'approval-expired');
  await vi.waitFor(() => expect(p.out).toContainEqual({ id: 42, result: { answers: {} } }));
  await vi.waitFor(() =>
    expect(
      t.db
        .prepare("select id from agent_inputs where state='pending' and run_id=?")
        .get(turn.runId),
    ).toBeUndefined(),
  );
});

it('L05 §5.6: discovery and dispatch require matching run identity and reject ambiguity before activation', async () => {
  const {
    t,
    k,
    rt,
    start,
    turn,
    peers: [peer],
    invoke,
  } = await liveFixture();
  const h = await rt.start(start);
  const args = config(peer.out);
  const inventory = async () => (await invoke(args, list)).data.includes('read_file');
  expect(await inventory()).toBe(true);
  const other = k.ids.next('run');
  t.db
    .prepare(
      `insert into runs(id,session_id,conversation_id,agent_id,status,trigger,
    initiating_principal,queue_ord,runtime,model_id,provider_connection_id,effort,
    permission_mode,root_run_id,queued_at,updated_at)
    select ?,session_id,conversation_id,agent_id,status,trigger,initiating_principal,
    queue_ord+1,runtime,model_id,provider_connection_id,effort,permission_mode,?,queued_at,updated_at
    from runs where id=?`,
    )
    .run(other, other, turn.runId);
  expect(await inventory()).toBe(false);
  t.db.prepare("update runs set status='cancelled' where id=?").run(other);
  await rt.send(h, turn);
  expect(await inventory()).toBe(true);
  t.db.prepare("update runs set runtime='acp' where id=?").run(turn.runId);
  expect(await inventory()).toBe(false);
  expect((await invoke(args, call('read_file', { path: 'missing' }))).data).toContain(
    '"isError":true',
  );
  expect(
    t.db.prepare('select step_id from tool_calls where run_id=?').get(turn.runId),
  ).toBeUndefined();
});
it('L05 §5.6: helper configuration is removed after an unsuccessful physical spawn', async () => {
  const { rt, start, spawn, deps, k } = await liveFixture();
  spawn.mockRejectedValueOnce(new Error('simulated failure'));
  await expect(rt.start(start)).rejects.toMatchObject({ code: 'runtime.protocol_error' });
  expect(spawn).toHaveBeenCalledOnce();
  expect(deps.lifecycle).not.toHaveBeenCalled();
  expect(
    (await readdir(k.opened.layout.tmp)).filter((name) => name.startsWith('runtime-')),
  ).toEqual([]);
  const h = await rt.start(start);
  await rt.dispose(h);
  expect(spawn).toHaveBeenCalledTimes(2);
});
it('L05 AC 20: the direct HTTP configuration uses a child environment label and no helper arguments', async () => {
  const {
    rt,
    start,
    spawn,
    peers: [p],
  } = await liveFixture('codex', { via: 'env', withoutHelper: true });
  const h = await rt.start(start);
  const [argv, options] = spawn.mock.calls[0]!;
  expect(Object.keys(options.env)).toEqual(['KODA_BRIDGE_TOKEN']);
  expect(argv).toEqual(['codex', 'app-server', '-c', 'mcp_servers={}']);
  const config = JSON.stringify(p.out);
  expect(config).toContain('"bearer_token_env_var":"KODA_BRIDGE_TOKEN"');
  expect(config).not.toContain('test-entry');
  await rt.dispose(h);
});
it('L05 AC 20: incompatible hook and transport cannot downgrade to a direct connection', async () => {
  const { rt, start, launch, spawn } = await liveFixture('claude-cli');
  launch.mediation = 'http-hook';
  await expect(rt.start(start)).rejects.toMatchObject({ code: 'runtime.blocked_by_policy' });
  expect(spawn).not.toHaveBeenCalled();
});

it('L05 AC 22: a cross-session signal revokes the precise process once and drops stale callbacks', async () => {
  const {
    rt,
    start,
    turn,
    t,
    crossSession,
    peers: [peer],
  } = await liveFixture();
  const opened = vi.spyOn(runtimeApi, 'openRuntimeBridge');
  onTestFinished(() => opened.mockRestore());
  const h = await rt.start(start);
  const endpoint = opened.mock.calls[0]?.[0];
  opened.mockRestore();
  if (!endpoint) throw new Error('Missing endpoint');
  await rt.send(h, turn);
  expect(endpoint.active()?.pid).toBe(peer.proc.pid);
  const op = {
    tool: 'commandExecution',
    input: { command: 'printf local', cwd: start.cwd },
    pid: peer.proc.pid,
    callId: 'foreign',
  };
  const policy = endpoint.mediation;
  const signal = new AbortController().signal;
  expect(await policy.permission({ ...start }, turn, op, signal)).toBe(false);
  expect(await policy.permission(start, { ...turn }, op, signal)).toBe(false);
  expect(await policy.permission(start, turn, { ...op, pid: op.pid + 1 }, signal)).toBe(false);
  await expect(policy.clientTool(start, { ...turn }, op, signal)).rejects.toMatchObject({
    code: 'runtime.blocked_by_policy',
  });
  endpoint.rejected(2);
  endpoint.crossSession();
  endpoint.crossSession();
  expect(endpoint.active()).toBeNull();
  expect(crossSession).toHaveBeenCalledExactlyOnceWith(start, peer.proc.pid);
  expect(await policy.permission(start, turn, op, signal)).toBe(false);
  expect(
    t.db.prepare("select count(*) from events where name='runtime.bridge_rejected'").pluck().get(),
  ).toBe(1);
  expect(
    t.db.prepare('select step_id from tool_calls where run_id=?').get(turn.runId),
  ).toBeUndefined();
  await rt.dispose(h);
  endpoint.crossSession();
  expect(crossSession).toHaveBeenCalledOnce();
});

it('L05 §5.13: even a one-shot launch rejects a preconfigured bridge', async () => {
  const { rt, start, launch, spawn } = await liveFixture();
  if (!start.credentialId) throw new Error('Missing fixture credential label');
  launch.helper = { command: 'stale-helper', args: [] };
  await expect(
    rt.oneShot({
      credentialId: start.credentialId,
      model: start.model,
      prompt: 'x',
      system: 'title',
      maxOutputTokens: 3,
      signal: start.signal,
    }),
  ).rejects.toMatchObject({ code: 'runtime.blocked_by_policy' });
  expect(spawn).not.toHaveBeenCalled();
});

it('L09 §5.10: without sandbox consent a required and unavailable sandbox denies command execution', async () => {
  const {
    rt,
    start,
    turn,
    t,
    peers: [p],
    m3,
    pending,
  } = await liveFixture();
  const h = await rt.start(start);
  await rt.send(h, turn);
  const params = {
    threadId: 'T',
    turnId: 'turn',
    itemId: 'blocked-1',
    command: 'printf fixture',
    cwd: start.cwd,
  };
  p.emit({ id: 126, method: 'item/commandExecution/requestApproval', params });
  const decision = () =>
    t.db
      .prepare(
        "select decision,reason_codes from guardrail_decisions where run_id=? and tool_name='commandExecution'",
      )
      .get(turn.runId);
  await vi.waitFor(() => expect(decision()).toBeDefined());
  if (m3.procs.sandbox.status() !== 'active' && process.platform !== 'win32') {
    expect(decision()).toEqual({
      decision: 'deny',
      reason_codes: expect.stringContaining('sandbox_unavailable'),
    });
    expect(await pending()).toBeUndefined();
    await vi.waitFor(() =>
      expect(p.out).toContainEqual({ id: 126, result: { decision: 'decline' } }),
    );
  } else {
    expect(decision()).toMatchObject({ decision: 'ask' });
  }
});
