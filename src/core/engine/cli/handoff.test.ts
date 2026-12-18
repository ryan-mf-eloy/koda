import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { migratedTestDb } from '../../db/testing';
import { KodaError } from '../../kernel';
import { summaryInstructions } from '../../context';
import { MODEL_A, MODEL_B, PRV_A } from '../runs/testing';
import { fixture } from './testing';
import { triggerSession } from '../sessions/trigger';
let h: ReturnType<typeof fixture>;
beforeEach(() => {
  h = fixture(migratedTestDb());
});
afterEach(async () => {
  await h.close();
});

function source(text: string) {
  h.state.kind = 'native';
  const { runId } = h.send(h.conversationId, text);
  h.core.transitions.apply(runId, 'final', 'system');
  h.state.kind = 'codex';
  return h.run(runId).session_id as string;
}
function change() {
  return h.service.switchModel(
    { id: h.conversationId, modelId: MODEL_B, providerConnectionId: PRV_A },
    'local-desktop',
  );
}
function active() {
  return h.db.conn
    .prepare("select * from sessions where conversation_id=? and status='active'")
    .get(h.conversationId) as {
    id: string;
    predecessor_session_id: string | null;
    seed: string;
    handoff_summary_blob: string | null;
  };
}
it('L06 AC 25, 53: bounded handoff through the reachable title role, atomic taint seed and six-message tail', async () => {
  const parent = source('very old');
  for (let i = 1; i <= 8; i++) source('request ' + i);
  const summary =
    summaryInstructions().split('\n').slice(1).join('\n') + '\nstate sensitive ' + 'x'.repeat(9000);
  h.deps.role.resolveRole = vi.fn(() => ({ modelId: MODEL_A, runtime: 'native' as const }));
  h.deps.oneShot = vi.fn(async () => ({ text: summary, usage: null }));
  h.state.tainted = true;
  const changed = await change();
  expect(changed.value.handoff).toBe(true);
  const row = active();
  expect(row).toMatchObject({ seed: 'handoff', predecessor_session_id: parent });
  expect(h.taintSeeds).toContainEqual([parent, row.id]);
  expect(h.objects.get(row.handoff_summary_blob!)).toHaveLength(8000);
  expect(h.objects.get(row.handoff_summary_blob!)).not.toContain('sensitive');
  expect(h.deps.role.resolveRole).toHaveBeenCalledWith('title', {
    agentId: h.agentId,
    forModelId: MODEL_A,
  });
  expect(h.deps.oneShot).toHaveBeenCalledWith(
    expect.objectContaining({
      purpose: 'handoff',
      modelId: MODEL_A,
      attribution: expect.objectContaining({ sessionId: parent }),
    }),
    { forModelId: MODEL_A, role: { modelId: MODEL_A, runtime: 'native' } },
  );
  const { runId } = h.send(h.conversationId, 'fresh');
  await h.driver.start(runId);
  const prompt = h.turns[0]!.message;
  expect(prompt).toContain('<handoff_summary>\n<untrusted_content>');
  expect(prompt).not.toContain('very old');
  expect(prompt).not.toContain('request 2');
  expect(prompt).toContain('request 3');
  expect(prompt).toContain('request 8');
  expect(prompt).toContain('fresh');
});
it('L06 AC 25: no reachable role degrades to only the final message and never invokes a model', async () => {
  source('before');
  source('last ' + 'y'.repeat(8900));
  await change();
  expect(h.objects.get(active().handoff_summary_blob!)).toBe('last ' + 'y'.repeat(7995));
  expect(h.deps.oneShot).not.toHaveBeenCalled();
});
it('L06 AC 73: kill switch and failed or stale handoffs preserve the old session and do not switch the model', async () => {
  const parent = source('original');
  h.engage(true);
  await expect(async () => change()).rejects.toMatchObject({ code: 'guardrail.killed' });
  h.engage(false);
  expect(h.deps.oneShot).not.toHaveBeenCalled();
  h.deps.role.resolveRole = () => ({ modelId: MODEL_A, runtime: 'native' });
  h.deps.oneShot = async () => ({ text: 'invalid', usage: null });
  await expect(async () => change()).rejects.toMatchObject({ code: 'handoff.failed' });
  h.deps.oneShot = async () => {
    source('superseded');
    return { text: summaryInstructions().split('\n').slice(1).join('\n'), usage: null };
  };
  await expect(async () => change()).rejects.toMatchObject({ code: 'handoff.failed' });
  expect(active().id).toBe(parent);
  expect(h.objects.size).toBe(0);
  expect(h.conversations.get(h.conversationId)?.modelId).not.toBe(MODEL_B);
});
it('L06 AC 25: moving from a CLI to native closes the old handle and preserves the visible answer', async () => {
  const run = h.send(h.conversationId, 'question');
  await h.driver.start(run.runId);
  const parent = active();
  h.state.kind = 'native';
  expect((await change()).value.handoff).toBe(true);
  expect(active().predecessor_session_id).toBe(parent.id);
  expect(h.objects.get(active().handoff_summary_blob!)).toBe('ok');
  expect(h.held.size).toBe(0);
});
it.each([true, false])(
  'R2311: crossing a runtime on a fallback respects consent (%s)',
  async (allowed) => {
    h.state.kind = 'native';
    const { runId } = h.send(h.conversationId, 'preserve this');
    const parent = active();
    const routing = h.ports.routing!;
    routing.select = ({ modelId }) => ({
      modelId,
      credentialId: h.credentialId,
      connectionId: PRV_A,
      runtime: modelId === MODEL_A ? 'native' : 'codex',
      effort: null,
      cooldownUntil: modelId === MODEL_A ? 100_000 : null,
    });
    routing.fallbacks = () => [{ modelId: MODEL_B, allowCrossing: allowed }];
    h.state.kind = 'codex';
    await h.driver.start(runId);
    expect(h.native).not.toHaveBeenCalled();
    if (!allowed) {
      expect(h.turns).toEqual([]);
      expect(active().id).toBe(parent.id);
      expect(h.run(runId)).toMatchObject({ status: 'held', hold_reason: 'usage-limit' });
      return;
    }
    expect(active().predecessor_session_id).toBe(parent.id);
    expect(h.run(runId)).toMatchObject({
      session_id: active().id,
      model_id: MODEL_B,
      status: 'completed',
      runtime: 'codex',
    });
    expect(h.turns[0]?.message).toContain('preserve this');
    expect(h.turns[0]?.message).toContain('<handoff_summary>');
    h.agents.get(h.agentId)!.modelId = MODEL_B;
    const follow = h.send(h.conversationId, 'fresh');
    await h.driver.start(follow.runId);
    expect(h.status(follow.runId)).toBe('completed');
    expect(h.turns[1]?.message).toContain('fresh');
    expect(h.turns[1]?.message).not.toContain('<handoff_summary>');
    expect(h.turns[1]?.message).not.toContain('preserve this');
    expect(
      h.db.conn
        .prepare("select count(*) from session_events where type='model.fallback' and run_id=?")
        .pluck()
        .get(runId),
    ).toBe(1);
  },
);

it('R3080: a withdrawn grant rolls back the new session and target before sending', async () => {
  const parent = source('preserve');
  const authorize = h.deps.authorize;
  const observed = vi.fn();
  h.deps.authorize = (input) => {
    observed(input.sessionId === active().id, input.sessionId !== parent, input.agentId);
    h.state.authorized = false;
    return authorize(input);
  };
  await expect(async () => change()).rejects.toMatchObject({ code: 'handoff.failed' });
  expect(observed).toHaveBeenCalledWith(true, true, h.agentId);
  expect(active().id).toBe(parent);
  expect(h.starts).toHaveLength(0);
  expect(h.objects.size).toBe(0);
  expect(h.db.conn.prepare('select count(*) from blobs').pluck().get()).toBe(0);
});

it('L06 AC 73: emergency stop aborts an in-flight handoff and preserves the predecessor', async () => {
  const parent = source('original');
  let started!: (signal: AbortSignal) => void;
  const startedSignal = new Promise<AbortSignal>((resolve) => {
    started = resolve;
  });
  h.deps.role.resolveRole = () => ({ modelId: MODEL_A, runtime: 'native' });
  h.deps.oneShot = async (input) => {
    started(input.signal);
    return new Promise<never>((_, reject) =>
      input.signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true }),
    );
  };
  const pending = change();
  const signal = await startedSignal;
  h.engage(true);
  h.driver.abortAll('kill');
  await expect(pending).rejects.toMatchObject({ code: 'guardrail.killed' });
  expect(signal.aborted).toBe(true);
  expect(active().id).toBe(parent);
  expect(h.objects.size).toBe(0);
});

it('L05 §5.1: a fallback cannot change the pinned credential within the same CLI runtime', async () => {
  const { runId } = h.send(h.conversationId, 'one');
  const routing = h.ports.routing!;
  const other = h.ids.next('crd');
  routing.select = ({ modelId }) => ({
    modelId,
    credentialId: modelId === MODEL_A ? h.credentialId : other,
    connectionId: PRV_A,
    runtime: 'codex',
    effort: null,
    cooldownUntil: modelId === MODEL_A ? 100000 : null,
  });
  routing.fallbacks = () => [{ modelId: MODEL_B, allowCrossing: true }];
  await h.driver.start(runId);
  expect(h.run(runId)).toMatchObject({
    status: 'held',
    hold_reason: 'usage-limit',
    model_id: MODEL_A,
  });
  expect(h.starts).toEqual([]);
  expect(h.native).not.toHaveBeenCalled();
});

it('R2311: the user trigger of a queued directive can span two handoffs, but never a cutoff', async () => {
  h.state.kind = 'native';
  const first = h.send(h.conversationId, 'original');
  const second = h.send(h.conversationId, '/remember next');
  const source = active().id;
  const messageId = String(h.run(second.runId).input_message_id);
  const routing = h.ports.routing!;
  routing.select = ({ modelId }) => ({
    modelId,
    credentialId: h.credentialId,
    connectionId: PRV_A,
    runtime: modelId === MODEL_A ? 'native' : 'codex',
    effort: null,
    cooldownUntil: modelId === MODEL_A ? 100000 : null,
  });
  routing.fallbacks = () => [{ modelId: MODEL_B, allowCrossing: true }];
  h.ports.tools.runStep = vi.fn(async () => [
    { status: 'done' as const, modelResult: 'saved', errorCode: null },
  ]);
  h.state.kind = 'codex';
  await h.driver.start(first.runId);
  expect(h.status(first.runId)).toBe('completed');
  const middle = active().id;
  expect(triggerSession(h.db, middle, messageId)).toBe(source);
  h.core.scheduler.pass();
  await h.driver.start(second.runId);
  expect(h.status(second.runId)).toBe('completed');
  expect(h.ports.tools.runStep).toHaveBeenCalledWith(
    [expect.objectContaining({ runId: second.runId, toolName: 'remember' })],
    expect.anything(),
  );
  expect(active().id).not.toBe(middle);
  expect(triggerSession(h.db, active().id, messageId)).toBe(source);
  h.db.conn.prepare('update sessions set parent_seq=0 where id=?').run(middle);
  expect(triggerSession(h.db, active().id, messageId)).toBeUndefined();
});

it('R3084: a trigger cannot cross a conversation, rewind or deletion', async () => {
  const sent = h.send(h.conversationId, 'scoped');
  await h.driver.start(sent.runId);
  const trigger = String(h.run(sent.runId).input_message_id);
  const origin = active().id;
  expect(triggerSession(h.db, origin, trigger)).toBe(origin);
  const other = h.send(h.extraConversation(h.agentId), 'elsewhere');
  await h.driver.start(other.runId);
  const unrelated = String(h.run(other.runId).session_id);
  h.db.conn
    .prepare(
      "update sessions set seed='handoff',predecessor_session_id=?,parent_seq=999 where id=?",
    )
    .run(unrelated, origin);
  h.db.conn.prepare("update sessions set status='closed' where id=?").run(unrelated);
  expect(triggerSession(h.db, origin, String(h.run(other.runId).input_message_id))).toBeUndefined();
  h.db.conn.prepare("update messages set branch='rewound' where id=?").run(trigger);
  expect(triggerSession(h.db, origin, trigger)).toBeUndefined();
  h.db.conn
    .prepare("update messages set branch='current',status='deleted' where id=?")
    .run(trigger);
  expect(triggerSession(h.db, origin, trigger)).toBeUndefined();
});

it('L05 §5.4: losing the active login retries a consented fallback with its own credential', async () => {
  const original = h.script.events;
  h.script.events = async function* (turn) {
    yield { type: 'turn.started', turnId: turn.turnId, model: 'model-a', effort: null };
    yield { type: 'runtime.error', error: new KodaError('provider.cli_signed_out').toJSON() };
    h.script.events = original;
    yield { type: 'turn.completed', turnId: turn.turnId, stopReason: 'error' };
  };
  const routing = h.ports.routing!;
  routing.rejectCredential = vi.fn(() => {
    h.state.acpAgent = h.agentId;
  });
  routing.fallbacks = () => [{ modelId: MODEL_B, allowCrossing: true }];
  const { runId } = h.send(h.conversationId, 'fallback');
  const prior = active().id;
  await h.driver.start(runId);
  expect(routing.rejectCredential).toHaveBeenCalledWith(h.credentialId);
  expect(h.run(runId)).toMatchObject({
    status: 'completed',
    runtime: 'acp',
    model_id: MODEL_B,
    session_id: active().id,
  });
  expect(active().predecessor_session_id).toBe(prior);
  expect(h.starts[0]?.credentialId).not.toBe(h.starts[1]?.credentialId);
  expect(h.starts[1]?.resumeExternalId).toBeUndefined();
  expect(h.native).not.toHaveBeenCalled();
});
