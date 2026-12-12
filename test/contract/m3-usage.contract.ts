import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CreationForm } from '@koda/contracts/entities/agent';
import type { KodaClient } from '@koda/contracts/rpc';
import { LEGS, type ContractBackend } from './transport';

/**
 * L21 §5.8 through the public procedures (adv-m3 renderer #2, #15): what a completed call, a
 * rejected call and a stream cut after its first part write to `usage.today`. The real leg drives
 * the scripted player (R125); its connection is local, so money stays 0 there and the priced and
 * unpriced cases are covered by the Core's ledger tests (`usage/recorder.test.ts`,
 * `usage/today.test.ts`). The mock leg simulates runs itself and skips.
 */

const form = (model: { providerId: string; modelId: string }): CreationForm => ({
  templateId: null,
  name: 'Ledger bot',
  role: 'Helper',
  description: '',
  mascot: { seed: 'ledger', shape: 'cloud', hue: 'moss', accessory: 'none' },
  providerId: model.providerId,
  modelId: model.modelId,
  effort: 'medium',
  instructions: 'Answer every question briefly and plainly, in one or two sentences.',
  tools: [],
  skills: [],
  disabledSkills: [],
  knowledge: [],
});

for (const leg of LEGS) {
  describe.skipIf(!leg.enabled)(`the ledger on the ${leg.name} Core (L21 §5.8)`, () => {
    let backend: ContractBackend | undefined;
    const ready = (): ContractBackend => {
      if (!backend) throw new Error(`the ${leg.name} backend did not start`);
      return backend;
    };
    const client = (): KodaClient => ready().client;

    beforeAll(async () => {
      backend = await leg.factory('team');
    }, 60_000);
    afterAll(async () => {
      await backend?.close();
      backend = undefined;
    });

    it(
      'a completed call adds its tokens; a rejected one adds a request and no tokens; a cut stream is estimated',
      { timeout: 60_000 },
      async (ctx) => {
        if (leg.name !== 'real' || !ready().model) ctx.skip();
        const model = ready().model;
        if (!model) return;
        const agent = (
          await client().agents.create({
            form: form(model),
            idempotencyKey: '01JM0CK00000000000000000A9',
          })
        ).value;
        const dm = (await client().conversations.create({ kind: 'dm', agentIds: [agent.id] }))
          .value;
        /** Sends `text` with `script` loaded and waits until the run settles (a hold is stopped). */
        const run = async (script: unknown, text: string) => {
          await client().test.fakeModel.load({ connectionId: model.providerId, script });
          const sent = await client().sessions.send({
            conversationId: dm.id,
            text,
            uploadIds: [],
            delivery: 'queue',
          });
          const runId = sent.value.runId;
          await expect
            .poll(async () => (await client().runs.get({ id: runId })).state, { timeout: 15_000 })
            .toMatch(/^(completed|failed|cancelled|held)$/);
          if ((await client().runs.get({ id: runId })).state === 'held') {
            await client().runs.stop({ runId });
          }
        };
        const before = await client().usage.today({});
        await run(
          { turns: [{ stream: [{ text: 'Fine.' }], usage: { input: 40, output: 5 } }] },
          'one',
          'completed',
        );
        const ok = await client().usage.today({});
        expect(ok.requests - before.requests).toBe(1);
        expect(ok.tokens - before.tokens).toBe(45);
        expect(ok.estimatedRequests).toBe(before.estimatedRequests);
        // An `auth` failure is rejected before any response: billed nothing, never estimated.
        await run({ turns: [{ error: { kind: 'auth' } }] }, 'two');
        const rejected = await client().usage.today({});
        expect(rejected.requests - ok.requests).toBe(1);
        expect(rejected.tokens).toBe(ok.tokens);
        expect(rejected.estimatedRequests).toBe(ok.estimatedRequests);
        // A stream dropped after its first part: the vendor answered, so the row is estimated.
        await run(
          { turns: [{ stream: [{ text: 'Partial answer' }, { abortAfterChunks: 1 }] }] },
          'three',
          'failed',
        );
        const cut = await client().usage.today({});
        expect(cut.requests - rejected.requests).toBeGreaterThanOrEqual(1);
        expect(cut.estimatedRequests - rejected.estimatedRequests).toBeGreaterThanOrEqual(1);
        expect(cut.tokens).toBeGreaterThan(rejected.tokens);
      },
    );
  });
}
