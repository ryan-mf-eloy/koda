import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KodaClient } from '@koda/contracts/rpc';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import { LEGS, type ContractBackend } from './transport';

/**
 * Shape cases of package A's procedures (L09 §3.1–§3.2, M3): `approvals.*` and the budget, limit,
 * kill-switch and state procedures of `guardrails.*`, on a fresh backend. Every call goes through
 * the validating client, so inputs and outputs are parsed with the contract schemas.
 *
 * A case runs on a leg only when that backend serves every procedure it calls: the mock leg once
 * the mock Core implements them (`MOCK_IMPLEMENTED`, package R), the real leg once the Core
 * advertises them in `capabilities` (package A's services are composed at M3 step 6, after
 * `core/guardrails` re-exports them). Until then the cases skip instead of asserting `rpc.not_found`.
 */

const UNKNOWN_APPROVAL = 'apr_01JM0CK0000000000000000099';
const SEEDED = ['bud_00000000000000000000000001', 'bud_00000000000000000000000002'];
const KEY = '01JM0CK00000000000000000A1';

async function codeOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (error) {
    return (error as { code?: string }).code ?? 'unknown';
  }
  return 'ok';
}

for (const leg of LEGS) {
  describe.skipIf(!leg.enabled)(`package A procedures on the ${leg.name} Core (L28 §5.4)`, () => {
    let backend: ContractBackend | undefined;
    let advertised = new Set<string>();
    const ready = (): ContractBackend => {
      if (!backend) throw new Error(`the ${leg.name} backend did not start`);
      return backend;
    };
    const served = (...paths: string[]) =>
      paths.every((p) => ready().inScope(p) && advertised.has(p));
    const client = (): KodaClient => ready().client;

    beforeAll(async () => {
      backend = await leg.factory('empty');
      const hello = await backend.client.system.hello({
        contractVersion: CONTRACT_VERSION,
        client: { kind: 'dev', version: '1' },
      });
      advertised = new Set(hello.capabilities.map((c) => c.slice(0, c.lastIndexOf('@'))));
    }, 30_000);
    afterAll(async () => {
      await backend?.close();
      backend = undefined;
    });

    it('approvals.list: a fresh install has no pending approval', async (ctx) => {
      if (!served('approvals.list')) ctx.skip();
      expect(await client().approvals.list({})).toEqual({ items: [], nextCursor: null });
      expect(await client().approvals.list({ state: 'expired', kind: 'tool' })).toEqual({
        items: [],
        nextCursor: null,
      });
    });

    it('needsYou.list and needsYou.count: a fresh install has nothing blocked on the user (L25 §3.1, R106)', async (ctx) => {
      if (!served('needsYou.list', 'needsYou.count')) ctx.skip();
      expect(await client().needsYou.list({})).toEqual({ items: [], nextCursor: null });
      expect(await client().needsYou.list({ limit: 100 })).toEqual({ items: [], nextCursor: null });
      expect(await client().needsYou.count({})).toEqual({ count: 0 });
    });

    it('approvals.get and approvals.answer: an unknown id is approval.not_found', async (ctx) => {
      if (!served('approvals.get', 'approvals.answer')) ctx.skip();
      expect(await codeOf(client().approvals.get({ approvalId: UNKNOWN_APPROVAL }))).toBe(
        'approval.not_found',
      );
      expect(
        await codeOf(client().approvals.answer({ approvalId: UNKNOWN_APPROVAL, answer: 'deny' })),
      ).toBe('approval.not_found');
    });

    it('approvals.retry and continueWithout: an unknown id is approval.not_found', async (ctx) => {
      if (!served('approvals.retry', 'approvals.continueWithout')) ctx.skip();
      expect(await codeOf(client().approvals.retry({ approvalId: UNKNOWN_APPROVAL }))).toBe(
        'approval.not_found',
      );
      expect(
        await codeOf(client().approvals.continueWithout({ approvalId: UNKNOWN_APPROVAL })),
      ).toBe('approval.not_found');
    });

    it('guardrails.budgets: the two seeded rows, run on equivalent and agent-day on billable', async (ctx) => {
      if (!served('guardrails.budgets')) ctx.skip();
      const rows = await client().guardrails.budgets({});
      const seeded = rows.filter((r) => SEEDED.includes(r.id));
      expect(seeded.map((r) => [r.scope, r.basis, r.seeded]).sort()).toEqual([
        ['agent-day', 'billable', true],
        ['run', 'equivalent', true],
      ]);
      expect(seeded.find((r) => r.scope === 'run')).toMatchObject({
        limitMicroUsd: 5_000_000,
        limitTokens: 2_000_000,
      });
    });

    it('guardrails.setBudget: a limit below the range is budget.out_of_range', async (ctx) => {
      if (!served('guardrails.setBudget')) ctx.skip();
      expect(await codeOf(client().guardrails.setBudget({ scope: 'run', limitMicroUsd: 1 }))).toBe(
        'budget.out_of_range',
      );
    });

    it('guardrails.removeBudget: a seeded row is budget.seeded', async (ctx) => {
      if (!served('guardrails.removeBudget')) ctx.skip();
      expect(await codeOf(client().guardrails.removeBudget({ budgetId: SEEDED[0] ?? '' }))).toBe(
        'budget.seeded',
      );
    });

    it('guardrails.setLimits: a narrowing applies at once, with or without an unlocked vault', async (ctx) => {
      if (!served('guardrails.setLimits')) ctx.skip();
      // The contract's input bounds equal the registry's ranges, so an out-of-range value is
      // refused at the RPC boundary (`rpc.invalid_input`) before `limit.out_of_range` can apply.
      const result = await client().guardrails.setLimits({ identicalCalls: 2 });
      expect(result.value.identicalCalls).toBe(2);
    });

    it('guardrails.state: released, with the integrity keys of L09 AC 69', async (ctx) => {
      if (!served('guardrails.state')) ctx.skip();
      const state = await client().guardrails.state({});
      expect(state.killSwitch).toEqual({ engaged: false, engagedAt: null, engagedBy: null });
      expect(Object.keys(state.integrity).sort()).toEqual([
        'anchorUnconfirmed',
        'resets',
        'reviewPending',
      ]);
    });

    // Last: it leaves this backend's switch engaged.
    it('guardrails.engageKillSwitch: engaged at once, and guardrails.state follows', async (ctx) => {
      if (!served('guardrails.engageKillSwitch', 'guardrails.state')) ctx.skip();
      const engaged = await client().guardrails.engageKillSwitch({ idempotencyKey: KEY });
      expect(engaged.value.killSwitch.engaged).toBe(true);
      expect(engaged.changeSeq).toBeGreaterThan(0);
      expect((await client().guardrails.state({})).killSwitch.engaged).toBe(true);
    });
  });
}
