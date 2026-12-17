import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMockCore, fixtureId, type MockCore } from '..';
import { installCrypto } from '../context/test-files';
import { seededConnectionId } from '../providers-seed';
import { MockScripts } from '../simulator/scripted-model';

installCrypto();
let core: MockCore;
const conversationId = fixtureId('cnv', 'dm-nova');
const section = 'private fixture heading';

beforeEach(() => {
  vi.useFakeTimers();
  core = createMockCore({ params: new URLSearchParams('live=off') });
});
afterEach(() => {
  core.dispose();
  vi.useRealTimers();
});

async function scriptedRead(scope: 'workspace' | 'other' = 'workspace') {
  const { client, state } = core;
  const { mcp } = client;
  const {
    value: { id, configHash },
  } = await mcp.createServer({
    name: 'test-reader',
    scope:
      scope === 'workspace'
        ? { kind: 'workspace' }
        : { kind: 'agent', id: fixtureId('agt', 'sage') },
    transport: 'http',
    url: 'https://documents.invalid/mcp',
  });
  await mcp.consent({ id, configHash });
  const {
    value: { toolsHash, tools },
  } = await mcp.previewTools({ id });
  await mcp.setEnabled({ id, enabled: true, toolsHash });
  await mcp.start({ id });
  const name = tools.find((t) => t.name === 'read_document')?.exposedName;
  if (!name) throw new Error('Expected a document tool');
  const providerId = seededConnectionId('ollama');
  const scripts = new MockScripts();
  Object.assign(state, { scripts });
  const conversation = state.conversation(conversationId);
  conversation.providerConnectionId = providerId;
  const [model] = state.providers.models;
  if (!model) throw new Error('Expected a demo model');
  conversation.modelId = model.id;
  const usage = { input: 1, output: 1 };
  scripts.load(providerId, {
    turns: [
      { stream: [{ toolCall: { name, args: {} } }], usage },
      { when: { toolResultFor: name }, stream: [{ text: 'Done.' }], usage },
    ],
  });
  const {
    value: { runId },
  } = await client.sessions.send({
    conversationId,
    text: 'Read',
    delivery: 'queue',
    uploadIds: [],
  });
  await vi.advanceTimersByTimeAsync(2_000);
  const log = core.sim.sessions.log(conversationId);
  const events = () => log.events.filter((e) => e.runId === runId);
  const blocks = () =>
    log.messages.filter((m) => m.runId === runId).flatMap((m) => m.message.blocks);
  const run = () => client.runs.get({ id: runId });
  return { run, runId, events, blocks, serverId: id, recorded: () => scripts.calls(providerId) };
}

async function pending() {
  const t = await scriptedRead();
  expect((await t.run()).state).toBe('waiting_input');
  const card = t.blocks().find((b) => b.type === 'form');
  if (!card || !card.id.startsWith('eli_')) throw new Error('Expected an MCP form');
  const id = card.id as `eli_${string}`;
  const answer = () =>
    core.client.mcp.respondElicitation({ id, action: 'accept', values: { section } });
  return { ...t, id, answer, card };
}

it('L15 AC 16 validates before settling once and keeps submitted text out of the log', async () => {
  const t = await pending();
  const { mcp } = core.client;
  const invalid: Record<string, string | number | boolean>[] = [
    {},
    { section: '' },
    { section: 42 },
    { section, other: true },
  ];
  for (const values of invalid) {
    await expect(
      mcp.respondElicitation({ id: t.id, action: 'accept', values }),
    ).rejects.toMatchObject({ code: 'rpc.invalid_input' });
  }
  await expect(
    mcp.respondElicitation({ id: t.id, action: 'decline', values: { section } }),
  ).rejects.toMatchObject({ code: 'rpc.invalid_input' });
  await expect(
    core.connect().mcp.respondElicitation({ id: t.id, action: 'cancel' }),
  ).rejects.toMatchObject({ code: 'rpc.forbidden' });
  await expect(
    core.client.toolInputs.answer({ requestId: t.card.id as `frm_${string}`, values: { section } }),
  ).rejects.toMatchObject({ code: 'tool.input_not_pending' });
  expect((await t.run()).state).toBe('waiting_input');
  const results = await Promise.allSettled([t.answer(), t.answer()]);
  expect(results).toMatchObject([
    { status: 'fulfilled', value: { value: { ok: true } } },
    { status: 'rejected', reason: { code: 'mcp.elicitation_expired' } },
  ]);
  await vi.advanceTimersByTimeAsync(610_000);
  expect((await t.run()).state).toBe('completed');
  expect(t.blocks()).toContainEqual({ ...t.card, submitted: true });
  expect(t.events().filter((e) => e.type.startsWith('input.'))).toMatchObject([
    { type: 'input.requested', payload: { kind: 'elicitation', requestId: t.id } },
    { type: 'input.answered', payload: { kind: 'elicitation', requestId: t.id } },
  ]);
  expect(
    JSON.stringify([t.events(), t.blocks(), t.recorded(), core.state.policy.audit]),
  ).not.toContain(section);
});

it.each(['cancel', 'decline'] as const)(
  'L15 AC 16 closes a form on %s without granting an app',
  async (action) => {
    const t = await pending();
    await core.client.mcp.respondElicitation({ id: t.id, action });
    await vi.advanceTimersByTimeAsync(2000);
    expect((await t.run()).state).toBe('completed');
    expect(t.blocks().find((b) => b.type === 'form')).toMatchObject(
      action === 'cancel' ? { closedReason: 'cancelled' } : { submitted: true },
    );
    await expect(t.answer()).rejects.toMatchObject({ code: 'mcp.elicitation_expired' });
  },
);

it.each(['deadline', 'stop', 'restart', 'remove', 'disable', 'cancel-run'] as const)(
  'L15 AC 16 consumes a pending form on %s',
  async (mode) => {
    const t = await pending();
    const {
      client: { mcp, runs },
    } = core;
    const id = t.serverId;
    if (mode === 'deadline') await vi.advanceTimersByTimeAsync(600_000);
    if (mode === 'stop') await mcp.stop({ id });
    if (mode === 'restart') await mcp.restart({ id });
    if (mode === 'remove') await mcp.removeServer({ id });
    if (mode === 'disable')
      await mcp.setToolEnabled({ serverId: id, name: 'read_document', enabled: false });
    if (mode === 'cancel-run') await runs.stop({ runId: t.runId });
    await expect(t.answer()).rejects.toMatchObject({ code: 'mcp.elicitation_expired' });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.events().filter((e) => e.type === 'input.expired')).toHaveLength(1);
    expect(t.blocks().find((b) => b.type === 'form')).toMatchObject({ closedReason: 'expired' });
    const run = await t.run();
    expect(run.state).toBe(mode === 'cancel-run' ? 'cancelled' : 'completed');
    if (mode !== 'cancel-run')
      expect(run.steps.find((s) => s.kind === 'tool')).toMatchObject({
        status: 'failed',
        errorCode: 'mcp.elicitation_expired',
      });
  },
);

it('L15 AC 16 cannot attach an out-of-scope server to a model call', async () => {
  const t = await scriptedRead('other');
  expect(t.blocks().some((b) => b.type === 'form')).toBe(false);
  expect((await t.run()).steps.find((s) => s.kind === 'tool')?.status).toBe('denied');
});

it('L15 AC 16 expires a live question on kill and keeps the run paused until manual resume', async () => {
  const t = await pending();
  const { guardrails, runs } = core.client;
  await guardrails.engageKillSwitch({});
  await expect(t.answer()).rejects.toMatchObject({ code: 'mcp.elicitation_expired' });
  await guardrails.releaseKillSwitch({ confirm: true });
  await vi.advanceTimersByTimeAsync(5_000);
  expect((await t.run()).state).toBe('paused');
  await runs.resume({ runId: t.runId });
  await vi.advanceTimersByTimeAsync(5_000);
  expect((await t.run()).state).toBe('completed');
  expect(t.events().filter((e) => e.type === 'input.expired')).toHaveLength(1);
});
