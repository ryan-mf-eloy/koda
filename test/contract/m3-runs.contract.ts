import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CreationForm } from '@koda/contracts/entities/agent';
import type { KodaClient } from '@koda/contracts/rpc';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import { RUN_FIXTURES } from '../fixtures/runs';
import { LEGS, type ContractBackend } from './transport';

/**
 * Package N (L06 §5 with L05 §5.2): a chat run end to end through the public procedures — send to
 * an agent on the fake provider's model, the run reaches `completed`, the agent's reply is listed
 * — and the `test.fakeModel.*` hooks, which a Core serves only when its host injects a fake model
 * (the headless test build does not, so they stay stubs there). Inputs and outputs go through the
 * validating client. The mock leg runs a case only once the mock Core implements every path it
 * calls (`MOCK_IMPLEMENTED`).
 */

const KEYS = {
  agent: '01JM0CK00000000000000000N1',
  send: '01JM0CK00000000000000000N2',
  toolAgent: '01JM0CK00000000000000000N3',
  toolSend: '01JM0CK00000000000000000N4',
} as const;
const UNKNOWN_CONNECTION = 'prv_01JM0CK0000000000000000099';

const form = (
  model: { providerId: string; modelId: string },
  name = 'Runner bot',
  mode?: 'ask',
): CreationForm => ({
  templateId: null,
  name,
  role: 'Helper',
  description: '',
  mascot: { seed: 'runner', shape: 'cloud', hue: 'moss', accessory: 'none' },
  providerId: model.providerId,
  modelId: model.modelId,
  effort: 'medium',
  instructions: 'Answer every question briefly and plainly, in one or two sentences.',
  tools: [],
  skills: [],
  disabledSkills: [],
  knowledge: [],
  ...(mode
    ? {
        permissions: {
          mode,
          canSendMessages: false,
          canSpendMoney: false,
          canDeleteFiles: false,
          canPublish: false,
          audience: 'only-me' as const,
        },
      }
    : {}),
});

async function codeOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (error) {
    return (error as { code?: string }).code ?? 'unknown';
  }
  return 'ok';
}

for (const leg of LEGS) {
  describe.skipIf(!leg.enabled)(`runs driven on the ${leg.name} Core (L06 §5)`, () => {
    let backend: ContractBackend | undefined;
    const ready = (): ContractBackend => {
      if (!backend) throw new Error(`the ${leg.name} backend did not start`);
      return backend;
    };
    const inScope = (...paths: string[]) => paths.every((p) => ready().inScope(p));
    const client = (): KodaClient => ready().client;

    beforeAll(async () => {
      backend = await leg.factory('team');
    }, 60_000);
    afterAll(async () => {
      await backend?.close();
      backend = undefined;
    });

    it('a message to an agent with a model is answered: the run completes and the reply is listed', async (ctx) => {
      const paths = ['agents.create', 'conversations.create', 'sessions.send', 'runs.get'];
      // The mock Core simulates runs itself (R-a); only a real Core drives one through the runner.
      if (leg.name !== 'real' || !inScope(...paths, 'messages.list') || !ready().model) ctx.skip();
      const model = ready().model;
      if (!model) return;
      const agent = (
        await client().agents.create({ form: form(model), idempotencyKey: KEYS.agent })
      ).value;
      const dm = (await client().conversations.create({ kind: 'dm', agentIds: [agent.id] })).value;
      const sent = await client().sessions.send({
        conversationId: dm.id,
        text: 'hello',
        uploadIds: [],
        delivery: 'queue',
        idempotencyKey: KEYS.send,
      });
      expect(['started', 'queued']).toContain(sent.value.disposition);
      await expect
        .poll(async () => (await client().runs.get({ id: sent.value.runId })).state, {
          timeout: 15_000,
        })
        .toBe('completed');
      const page = await client().messages.list({ conversationId: dm.id });
      const reply = page.items.find((m) => m.author.kind === 'agent');
      expect(reply).toBeDefined();
      expect(JSON.stringify(reply?.blocks)).toContain('ok');
    });

    it('M3 exit gate: a scripted write that needs approval waits; allow-once runs it and the run completes', async (ctx) => {
      // R125: the headless test Core answers the connection with its scripted player.
      if (leg.name !== 'real' || !ready().model) ctx.skip();
      const model = ready().model;
      if (!model) return;
      const loaded = await client().test.fakeModel.load({
        connectionId: model.providerId,
        script: RUN_FIXTURES.writeNeedsApproval,
      });
      expect(loaded.value.turns).toBe(2);
      const agent = (
        await client().agents.create({
          form: form(model, 'Tool bot', 'ask'),
          idempotencyKey: KEYS.toolAgent,
        })
      ).value;
      const dm = (await client().conversations.create({ kind: 'dm', agentIds: [agent.id] })).value;
      const sent = await client().sessions.send({
        conversationId: dm.id,
        text: 'please write the notes',
        uploadIds: [],
        delivery: 'queue',
        idempotencyKey: KEYS.toolSend,
      });
      const runId = sent.value.runId;
      const state = async () => (await client().runs.get({ id: runId })).state;
      await expect.poll(state, { timeout: 15_000 }).toBe('waiting_approval');
      const pending = await client().approvals.list({ state: 'pending' });
      const approval = pending.items.find((a) => a.runId === runId);
      expect(approval?.kind).toBe('tool');
      if (!approval) return;
      await client().approvals.answer({ approvalId: approval.id, answer: 'allow-once' });
      await expect.poll(state, { timeout: 15_000 }).toBe('completed');
      const page = await client().messages.list({ conversationId: dm.id });
      expect(JSON.stringify(page.items)).toContain('Done: notes.md is written.');
      const calls = await client().test.fakeModel.calls({ connectionId: model.providerId });
      expect(calls.calls).toHaveLength(2);
      expect(JSON.stringify(calls.calls[1])).toContain('write_file');
    });

    it('test.fakeModel.*: without a host fake model the hooks are not served', async (ctx) => {
      if (!inScope('test.fakeModel.load', 'test.fakeModel.calls')) ctx.skip();
      const hello = await client().system.hello({
        contractVersion: CONTRACT_VERSION,
        client: { kind: 'dev', version: '1' },
      });
      if (hello.capabilities.includes('test.fakeModel.load@0.4')) ctx.skip();
      expect(
        await codeOf(client().test.fakeModel.calls({ connectionId: UNKNOWN_CONNECTION })),
      ).toBe('rpc.not_found');
    });
  });
}
