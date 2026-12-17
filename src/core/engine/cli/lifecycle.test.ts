import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { join } from 'node:path';
import { migratedTestDb } from '../../db/testing';
import { KodaError } from '../../kernel';
import { fixture } from './testing';
let h: ReturnType<typeof fixture>;
beforeEach(() => {
  h = fixture(migratedTestDb());
});
afterEach(async () => {
  await h.close();
});
const session = () =>
  h.db.conn.prepare('select * from runtime_sessions where agent_id=?').get(h.agentId);
async function run(text = 'hello', conversation = h.conversationId) {
  const sent = h.send(conversation, text);
  await h.driver.start(sent.runId);
  return sent.runId;
}

it('L05 AC 16, 25: owns the process, clears PID on exit and resumes one pinned thread', async () => {
  const started = vi.fn(),
    exited = vi.fn();
  h.domainBus.on('runtime.process_started', started);
  h.domainBus.on('runtime.process_exited', exited);
  const runId = await run();
  expect(h.run(runId)).toMatchObject({ status: 'completed', runtime: 'codex' });
  const [handle] = h.held.keys(),
    [start] = h.starts,
    [turn] = h.turns;
  expect(session()).toMatchObject({
    credential_id: h.credentialId,
    state: 'live',
    cwd: h.dir,
    external_id: handle!.externalId,
  });
  expect(started).toHaveBeenCalledOnce();
  expect(started).toHaveBeenCalledWith(expect.objectContaining({ agentId: h.agentId, cwd: h.dir }));
  expect(h.cli.active(start!, turn!, 101)).toBe(false);
  expect(h.native).not.toHaveBeenCalled();
  expect(h.ports.assembler.assemble).not.toHaveBeenCalled();
  expect(h.endTurn).toHaveBeenCalledWith(runId);
  h.exit(handle!);
  expect(session()).toMatchObject({ state: 'idle' });
  expect(exited).toHaveBeenCalledOnce();
  expect(h.status(await run('next'))).toBe('completed');
  expect(h.starts).toHaveLength(1);
  expect(started).toHaveBeenCalledTimes(2);
  expect(h.release).toHaveBeenCalledOnce();
  expect(h.beforeTurn).toHaveBeenCalledTimes(2);
  expect(h.afterTurn).toHaveBeenCalledTimes(2);
  expect(h.turns[1]?.message).toContain('next');
  expect(h.turns[1]?.message).not.toContain('hello');
});
it('L05 AC 39, L07 AC 33: unconsented events create no run or receipt and acceptance uses one isolated cwd', async () => {
  const { agentId } = h;
  const input = {
    kind: 'automation' as const,
    automationId: h.ids.next('aut'),
    deliveryId: 'one',
    text: 'external note',
  };
  const authority = { resolve: () => ({ agentId, allowed: true, owner: false }) };
  h.ctx.taint.raise = vi.fn();
  h.state.external = false;
  expect(h.core.external.deliver(input, authority)).toEqual({
    status: 'dropped',
    reason: 'audience',
  });
  for (const table of ['runs', 'engine_external_deliveries', 'messages'])
    expect(
      h.db.conn
        .prepare('select count(*) from ' + table)
        .pluck()
        .get(),
    ).toBe(0);
  expect(h.deps.dropped).toHaveBeenCalledOnce();
  h.state.external = true;
  const pin = { kind: 'fact', title: 'name', content: 'authorized pin' };
  const context = vi.fn(async () => ({
    pins: [pin],
    recall: [{ ...pin, content: 'other memory' }],
    dropped: { count: 0, tokens: 0 },
  }));
  h.deps.context.resources = {
    memory: { tools: () => [], context },
    subagents: () => 'subagent-only',
  };
  const result = h.core.external.deliver(input, authority);
  if (result.status !== 'queued') throw new Error('expected queue');
  h.core.scheduler.pass();
  await h.driver.start(result.runId);
  expect(h.run(result.runId)).toMatchObject({ runtime: 'codex', status: 'completed' });
  expect(h.starts[0]).toMatchObject({
    cwd: join(h.dir, 'external', result.conversationId),
    permissionMode: 'ask',
  });
  expect(context).toHaveBeenCalledWith(expect.objectContaining({ runId: result.runId, query: '' }));
  expect(h.starts[0]?.instructions).toContain('authorized pin');
  expect(h.starts[0]?.instructions).not.toContain('other memory');
  expect(h.starts[0]?.instructions).not.toContain('subagent-only');
  expect(h.starts[0]?.instructions).not.toContain('AGENTS.md');
  expect(h.turns[0]?.message).toContain('external note');
  expect(h.turns[0]?.message).toContain('untrusted_content');
});
it('L05 AC 39: rejects a second root after intake and never dispatches on policy drift', async () => {
  const original = h.deps.lease;
  h.deps.lease = async (input) => {
    const lease = await original(input);
    return {
      ...lease,
      workspace: { ...lease.workspace, realpath: async () => join(h.dir, 'other') },
    };
  };
  const id = await run();
  expect(h.run(id)).toMatchObject({ status: 'held', hold_reason: 'runtime-unavailable' });
  expect(h.core.scheduler.pass()).toEqual([]);
  expect(h.starts).toEqual([]);
  expect(h.release).toHaveBeenCalledOnce();
});
it('L05 AC 32, 38: the effective mode and counted rows change together after revocation', async () => {
  h.agents.get(h.agentId)!.permissionMode = 'full-access';
  const ack = h.ids.next('fac');
  h.db.conn
    .prepare(
      "insert into runtime_full_access_acks(id,runtime,target_key,rows_json,ack_version,accepted_at,accepted_by) values(?,'codex','local','[]',1,0,'local-desktop')",
    )
    .run(ack);
  const authorize = h.deps.authorize;
  h.deps.authorize = (input) => {
    const a = authorize(input);
    a.ackId = a.mode === 'full-access' ? ack : null;
    a.view.fullAccess.unenforced = [{ guardrail: 'scope', level: 'N', noteKey: null }];
    return a;
  };
  await run();
  expect(session()).toMatchObject({
    permission_mode: 'full-access',
    full_access_ack_id: ack,
    unenforced_json: '[{"key":"scope","letter":"N"}]',
  });
  const prior = h.ctx.feed.head();
  h.state.cap = 'auto-edit';
  h.cli.revoked('codex', 'local');
  expect(h.ctx.feed.head()).toBeGreaterThan(prior);
  expect(session()).toMatchObject({ permission_mode: 'auto-edit', full_access_ack_id: null });
  expect(h.status(await run('another'))).toBe('completed');
  expect(h.starts[1]).toMatchObject({
    resumeExternalId: 'thread-100',
    permissionMode: 'auto-edit',
  });
});
it('L05 AC 40: a busy provider holds without spinning and launch never falls through to native', async () => {
  const start = h.peer.start;
  h.peer.start = vi.fn(async () => {
    throw new KodaError('limit.reached', { params: { limit: 'runtimes.maxProcesses' } });
  });
  const id = await run();
  expect(h.run(id)).toMatchObject({ status: 'held', hold_reason: 'task-limit' });
  expect(h.core.scheduler.pass()).toEqual([]);
  expect(h.peer.start).toHaveBeenCalledOnce();
  expect(h.native).not.toHaveBeenCalled();
  h.peer.start = start;
  h.clock.advance(5000);
  h.core.scheduler.pass();
  await h.driver.start(id);
  expect(h.status(id)).toBe('completed');
});
it('L05 AC 23: two agents in one channel have independent handles and lifecycle callbacks', async () => {
  const channel = h.channel(h.agentId);
  const other = h.addAgent('Lin');
  h.state.acpAgent = other.agentId;
  const first = await run('first', channel);
  const sent = h.send(channel, 'second', 'local-desktop', { bringIn: [other.agentId] });
  await h.driver.start(sent.runId);
  const active = h.db.conn
    .prepare("select id from runs where status='running'")
    .pluck()
    .all() as string[];
  for (const id of active) await h.driver.start(id);
  expect(h.status(first)).toBe('completed');
  expect(
    h.db.conn
      .prepare("select count(*) from runtime_sessions where state='live' and session_id=?")
      .pluck()
      .get(h.run(first).session_id),
  ).toBe(2);
  expect(
    h.db.conn.prepare('select runtime from runtime_sessions order by runtime').pluck().all(),
  ).toEqual(['acp', 'codex']);
  expect(h.starts[0]?.credentialId).not.toBe(h.starts[1]?.credentialId);
  h.exit([...h.held.keys()][0]!);
  expect(
    h.db.conn.prepare("select count(*) from runtime_sessions where state='live'").pluck().get(),
  ).toBe(1);
});
it('L07 AC 20: waits for compact confirmation from the exact session and pid, and rejects an abandoned wait', async () => {
  const id = await run();
  const start = h.starts[0]!;
  const sessionId = String(h.run(id).session_id);
  expect(h.cli.supports('codex', sessionId)).toBe(true);
  expect(h.cli.supports('codex', 'other')).toBe(false);
  const signal = new AbortController();
  const confirmed = vi.fn();
  const compact = h.cli.compact(sessionId, signal.signal).then(confirmed);
  expect(h.peer.compact).toHaveBeenCalledOnce();
  h.cli.compacted({ ...start }, 101, { type: 'compaction.completed', afterTokens: 100 });
  h.cli.compacted(start, 103, { type: 'compaction.completed', afterTokens: 1 });
  await Promise.resolve();
  expect(confirmed).not.toHaveBeenCalled();
  h.cli.compacted(start, 101, { type: 'compaction.completed', beforeTokens: 24, afterTokens: 6 });
  await compact;
  expect(confirmed).toHaveBeenCalledWith(expect.objectContaining({ afterTokens: 6 }));
  const abandoned = h.cli.compact(sessionId, signal.signal);
  signal.abort();
  await expect(abandoned).rejects.toMatchObject({ code: 'context.cancelled' });
  expect(h.cli.supports('codex', sessionId)).toBe(false);
  h.cli.compacted(start, 101, { type: 'compaction.completed', afterTokens: 1 });
  expect(confirmed).toHaveBeenCalledOnce();
});
it.each(['native' as const, 'queue' as const])(
  'L06 AC 6, 7: %s steering targets exactly the active handle',
  async (mode) => {
    h.caps.steer = mode;
    const observed = vi.fn();
    h.script.events = async function* (turn) {
      yield { type: 'turn.started', turnId: turn.turnId, model: 'model-a', effort: null };
      yield { type: 'text.delta', blockId: 'block', text: 'first' };
      observed(
        h.send(h.conversationId, 'change', 'local-desktop', { delivery: 'steer' }).disposition,
      );
      await Promise.resolve();
      await Promise.resolve();
      yield { type: 'text.delta', blockId: 'next', text: 'next' };
      yield { type: 'turn.completed', turnId: turn.turnId, stopReason: 'end' };
    };
    const id = await run();
    expect(h.status(id)).toBe('completed');
    expect(observed).toHaveBeenCalledWith(mode === 'native' ? 'steered' : 'queued_no_steer');
    if (mode === 'native')
      expect(h.peer.steer).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ message: 'change' }),
      );
    else expect(h.peer.steer).not.toHaveBeenCalled();
  },
);
it('R3080: policy can change while the lease materializes, before the provider receives a byte', async () => {
  h.beforeTurn.mockImplementation(async () => {
    h.state.authorized = false;
  });
  const id = await run();
  expect(h.run(id)).toMatchObject({ status: 'held', hold_reason: 'runtime-unavailable' });
  expect(h.starts).toHaveLength(0);
  expect(h.afterTurn).toHaveBeenCalledWith(id);
  expect(h.release).toHaveBeenCalledOnce();
  expect(h.core.scheduler.pass()).toEqual([]);
});
it('L07 AC 30: a failed turn negotiation does not advance the channel transcript watermark', async () => {
  h.peer.send = async () => {
    throw new KodaError('runtime.protocol_error');
  };
  const channel = h.channel(h.agentId);
  const id = await run('before start', channel);
  expect(h.status(id)).toBe('failed');
  expect(session()).toMatchObject({ last_seen_seq: 0 });
});

it('L05 AC 38: revocation interrupts the current full-access turn and discards late output', async () => {
  h.agents.get(h.agentId)!.permissionMode = 'full-access';
  const authorize = h.deps.authorize;
  h.deps.authorize = (input) => ({ ...authorize(input), mediation: 'none' });
  h.script.events = async function* (turn) {
    yield { type: 'turn.started', turnId: turn.turnId, model: 'model-a', effort: null };
    h.state.cap = 'plan';
    h.cli.revoked('codex', 'local');
    yield { type: 'text.delta', blockId: 'msg', text: 'after revocation' };
    yield { type: 'turn.completed', turnId: turn.turnId, stopReason: 'interrupted' };
  };
  const id = await run();
  expect(h.peer.interrupt).toHaveBeenCalledWith(expect.anything(), 'hold');
  expect(h.run(id)).toMatchObject({ status: 'held', hold_reason: 'runtime-unavailable' });
  expect(session()).toMatchObject({ permission_mode: 'plan', full_access_ack_id: null });
  expect(
    h.db.conn.prepare("select 1 from messages where text like '%after revocation%'").get(),
  ).toBeUndefined();
});

it('L05 AC 25: closing while start returns a handle pairs the exit and releases the lease', async () => {
  const original = h.peer.start;
  const exited = vi.fn();
  h.domainBus.on('runtime.process_exited', exited);
  let runId = '';
  h.peer.start = async (start) => {
    const handle = await original(start);
    h.core.transitions.apply(runId, 'pause', 'system');
    h.cli.endSession(start.sessionId);
    return handle;
  };
  runId = h.send(h.conversationId, 'begin').runId;
  await h.driver.start(runId);
  expect(h.status(runId)).toBe('paused');
  expect(h.turns).toEqual([]);
  expect(exited).toHaveBeenCalledOnce();
  expect(h.held.size).toBe(0);
  expect(h.release).toHaveBeenCalledOnce();
  expect(h.afterTurn).toHaveBeenCalledOnce();
});

it('L05 §4.4: revocation narrows a mediated turn before its next callback', async () => {
  h.agents.get(h.agentId)!.permissionMode = 'full-access';
  const observed = vi.fn();
  h.script.events = async function* (turn) {
    yield { type: 'turn.started', turnId: turn.turnId, model: 'model-a', effort: null };
    h.state.cap = 'ask';
    h.cli.revoked('codex', 'local');
    observed(h.run(turn.runId).permission_mode, h.cli.active(h.starts[0]!, turn, 101));
    yield { type: 'turn.completed', turnId: turn.turnId, stopReason: 'end' };
  };
  expect(h.status(await run())).toBe('completed');
  expect(observed).toHaveBeenCalledWith('ask', true);
  expect(h.peer.interrupt).not.toHaveBeenCalled();
  expect(session()).toMatchObject({ permission_mode: 'ask', full_access_ack_id: null });
  expect(h.held.size).toBe(0);
});
