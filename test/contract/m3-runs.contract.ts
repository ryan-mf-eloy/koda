import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CreationForm } from '@koda/contracts/entities/agent';
import type { KodaClient } from '@koda/contracts/rpc';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import { LEGS, type ContractBackend } from './transport';

/**
 * Package N (L06 §5 with L05 §5.2): a chat run end to end through the public procedures — send to
 * an agent on the fake provider's model, the run reaches `completed`, the agent's reply is listed
 * — and the `test.fakeModel.*` hooks, which a Core serves only when its host injects a fake model
 * (the headless test build does not, so they stay stubs there). Inputs and outputs go through the
 * validating client. The mock leg runs a case only once the mock Core implements every path it
 * calls (`MOCK_IMPLEMENTED`).
 */

const KEYS = { agent: '01JM0CK00000000000000000N1', send: '01JM0CK00000000000000000N2' } as const;
const UNKNOWN_CONNECTION = 'prv_01JM0CK0000000000000000099';

const form = (model: { providerId: string; modelId: string }): CreationForm => ({
  templateId: null,
  name: 'Runner bot',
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
