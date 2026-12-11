import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KodaClient } from '@koda/contracts/rpc';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import { connectFakeModel } from './seed';
import { LEGS, type ContractBackend } from './transport';

/**
 * Shape cases of package C's five `providers.*` procedures (L04 §3, §5.8, §5.9; M2 team brief
 * rule 9) on a fresh backend: the seeded `model_defaults` row, the three setters and the errors a
 * backend with no connected provider answers. Every call goes through the validating client, so
 * inputs and outputs are parsed with the contract schemas. The mock leg runs a case only once the
 * mock Core implements its procedure (`MOCK_IMPLEMENTED`, package R).
 */

const UNKNOWN_MODEL = 'prv_01JM0CK0000000000000000099:no-such-model';
const KEY = '01JM0CK00000000000000000C1';

const PATHS = [
  'providers.defaults',
  'providers.modelUsage',
  'providers.setDefault',
  'providers.setFallback',
  'providers.setDefaultEffort',
] as const;

async function codeOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (error) {
    return (error as { code?: string }).code ?? 'unknown';
  }
  return 'ok';
}

for (const leg of LEGS) {
  describe.skipIf(!leg.enabled)(`model policy on the ${leg.name} Core (L28 §5.4)`, () => {
    let backend: ContractBackend | undefined;
    const ready = (): ContractBackend => {
      if (!backend) throw new Error(`the ${leg.name} backend did not start`);
      return backend;
    };
    /** The case runs when the backend is held to every path it calls. */
    const inScope = (...paths: string[]) => paths.every((p) => ready().inScope(p));
    const client = (): KodaClient => ready().client;

    beforeAll(async () => {
      backend = await leg.factory('fresh');
    }, 30_000);
    afterAll(async () => {
      await backend?.close();
      backend = undefined;
    });

    it('advertises the five procedures it serves', async (ctx) => {
      if (!inScope(...PATHS)) ctx.skip();
      const hello = await client().system.hello({
        contractVersion: CONTRACT_VERSION,
        client: { kind: 'dev', version: '1' },
      });
      for (const path of PATHS) expect(hello.capabilities).toContain(`${path}@0.3`);
    });

    it('providers.defaults: a fresh install has no role model, effort medium, fallback on without consent', async (ctx) => {
      if (!inScope('providers.defaults')) ctx.skip();
      expect(await client().providers.defaults({})).toEqual({
        chat: null,
        coding: null,
        fast: null,
        title: null,
        fallback: { modelId: null, enabled: true, allowCrossing: false },
        effort: 'medium',
      });
    });

    it('providers.setDefaultEffort and providers.setFallback return the defaults and a change seq', async (ctx) => {
      if (!inScope('providers.setDefaultEffort', 'providers.setFallback')) ctx.skip();
      const effort = await client().providers.setDefaultEffort({
        effort: 'high',
        idempotencyKey: KEY,
      });
      expect(effort.value.effort).toBe('high');
      expect(effort.changeSeq).toBeGreaterThan(0);
      // A replay with the same key answers the first result.
      const replay = await client().providers.setDefaultEffort({
        effort: 'high',
        idempotencyKey: KEY,
      });
      expect(replay).toEqual(effort);
      const fallback = await client().providers.setFallback({
        modelId: null,
        enabled: false,
        allowCrossing: true,
      });
      expect(fallback.value.fallback).toEqual({
        modelId: null,
        enabled: false,
        allowCrossing: true,
      });
      const kept = await client().providers.setFallback({ modelId: null, enabled: true });
      expect(kept.value.fallback).toEqual({ modelId: null, enabled: true, allowCrossing: true });
    });

    it('providers.setDefault clears title and refuses a model no connection serves', async (ctx) => {
      if (!inScope('providers.setDefault')) ctx.skip();
      const cleared = await client().providers.setDefault({ role: 'title', modelId: null });
      expect(cleared.value.title).toBeNull();
      expect(
        await codeOf(client().providers.setDefault({ role: 'chat', modelId: UNKNOWN_MODEL })),
      ).toBe('model.unavailable');
    });

    it('providers.modelUsage: a model without a models row is provider.model_not_found', async (ctx) => {
      if (!inScope('providers.modelUsage')) ctx.skip();
      expect(await codeOf(client().providers.modelUsage({ modelId: UNKNOWN_MODEL }))).toBe(
        'provider.model_not_found',
      );
    });

    it('real leg: a synced model becomes the chat default and answers its usage (L04 §5.8)', async (ctx) => {
      const { provider } = ready();
      if (!provider) return ctx.skip();
      const model = await connectFakeModel(client(), provider.url);
      const set = await client().providers.setDefault({ role: 'chat', modelId: model.modelId });
      expect(set.value.chat).toBe(model.modelId);
      expect((await client().providers.defaults({})).chat).toBe(model.modelId);
      const usage = await client().providers.modelUsage({ modelId: model.modelId });
      expect(usage).toBeDefined();
    });
  });
}
