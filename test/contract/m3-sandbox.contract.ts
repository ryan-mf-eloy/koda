import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KodaClient } from '@koda/contracts/rpc';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import { LEGS, type ContractBackend } from './transport';

/**
 * Shape cases of package P's procedure, `guardrails.setAllowUnsandboxed` (L09 §3.2, §5.10), on a
 * fresh backend. Its result is G's `guardrails.state`, so a Core serves it only once G has landed;
 * until then it is not advertised and answers `rpc.not_found` (m3-stubs). The cases that need it
 * served run where the backend advertises it; the mock leg runs a case only once the mock Core
 * implements the procedure (`MOCK_IMPLEMENTED`).
 */

const PATH = 'guardrails.setAllowUnsandboxed';
const KEY_A = '01JM0CK00000000000000000D1';
const KEY_B = '01JM0CK00000000000000000D2';

async function codeOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (error) {
    return (error as { code?: string }).code ?? 'unknown';
  }
  return 'ok';
}

for (const leg of LEGS) {
  describe.skipIf(!leg.enabled)(`sandbox switch on the ${leg.name} Core (L09 §5.10)`, () => {
    let backend: ContractBackend | undefined;
    let served = false;
    const ready = (): ContractBackend => {
      if (!backend) throw new Error(`the ${leg.name} backend did not start`);
      return backend;
    };
    const client = (): KodaClient => ready().client;

    beforeAll(async () => {
      backend = await leg.factory('empty');
      const hello = await backend.client.system.hello({
        contractVersion: CONTRACT_VERSION,
        client: { kind: 'dev', version: '1' },
      });
      served = hello.capabilities.some((c) => c.startsWith(`${PATH}@`));
    }, 30_000);
    afterAll(async () => {
      await backend?.close();
      backend = undefined;
    });

    it('answers rpc.not_found while it is not advertised', async (ctx) => {
      if (!ready().inScope(PATH) || served) ctx.skip();
      expect(
        await codeOf(
          client().guardrails.setAllowUnsandboxed({ value: false, idempotencyKey: KEY_A }),
        ),
      ).toBe('rpc.not_found');
    });

    it('L09 AC 28: turning the switch on needs the acknowledgement', async (ctx) => {
      if (!ready().inScope(PATH) || !served) ctx.skip();
      const state = await client().guardrails.state({});
      const local = state.sandbox.find((row) => row.target === 'local');
      // A Windows backend has no sandbox and starts allowed (AC 71); the rule is the same once
      // the target is unacknowledged.
      if (local?.acknowledged) ctx.skip();
      expect(
        await codeOf(
          client().guardrails.setAllowUnsandboxed({ value: true, idempotencyKey: KEY_A }),
        ),
      ).toBe('guardrail.unsandboxed_ack_required');
    });

    it('returns the guardrails state and a change seq; the local row keeps the acknowledgement', async (ctx) => {
      if (!ready().inScope(PATH) || !served) ctx.skip();
      // Turning the switch on widens a covered row: it is signed, so the vault must be unlocked
      // (L03 §5.14); a fresh Core has none yet.
      const vault = await client().vault.status({});
      if (vault.state === 'uninitialized') {
        await client().vault.setup({
          method: 'passphrase',
          passphrase: 'contract pass phrase one',
        });
      }
      const on = await client().guardrails.setAllowUnsandboxed({
        value: true,
        acknowledge: true,
        idempotencyKey: KEY_A,
      });
      expect(on.changeSeq).toBeGreaterThan(0);
      expect(on.value.sandbox.find((row) => row.target === 'local')).toMatchObject({
        allowUnsandboxed: true,
        acknowledged: true,
      });
      const off = await client().guardrails.setAllowUnsandboxed({
        value: false,
        idempotencyKey: KEY_B,
      });
      expect(off.changeSeq).toBeGreaterThan(on.changeSeq);
      expect(off.value.sandbox.find((row) => row.target === 'local')).toMatchObject({
        allowUnsandboxed: false,
        acknowledged: true,
      });
    });
  });
}
