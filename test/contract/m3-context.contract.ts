import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ContextUsageEntity } from '@koda/contracts/entities/context';
import type { KodaClient } from '@koda/contracts/rpc';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import {
  bufferTokensFor,
  compactionThreshold,
  limitTokensOf,
  outputReserveOf,
} from '../../src/core/context';
import { LEGS, type ContractBackend } from './transport';

/**
 * Package X (L07 at M3): `chat.slashCommands` shape cases on both legs (team brief rule 9), and the
 * UI parity of L07 AC 7 (the Core's threshold equals the renderer's `compactThreshold()`). Every
 * call goes through the validating client, so inputs and outputs are parsed with the contract
 * schemas. The mock leg runs a case only once the mock Core implements the procedure
 * (`MOCK_IMPLEMENTED`, package R-a).
 */

const UNKNOWN = 'cnv_01JM0CK0000000000000000077';

async function codeOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (error) {
    return (error as { code?: string }).code ?? 'unknown';
  }
  return 'ok';
}

for (const leg of LEGS) {
  describe.skipIf(!leg.enabled)(`context on the ${leg.name} Core (L07 §3.1)`, () => {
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

    it('advertises chat.slashCommands', async (ctx) => {
      if (!inScope('chat.slashCommands')) ctx.skip();
      const hello = await client().system.hello({
        contractVersion: CONTRACT_VERSION,
        client: { kind: 'dev', version: '1' },
      });
      expect(hello.capabilities).toContain('chat.slashCommands@0.4');
    });

    it('chat.slashCommands: a DM lists slash-named commands with message-key descriptions, no /compact at M3', async (ctx) => {
      if (!inScope('chat.slashCommands', 'conversations.list')) ctx.skip();
      const page = await client().conversations.list({});
      const dm = page.items.find((c) => c.kind === 'dm');
      if (!dm) throw new Error('the seeded team has no DM');
      const commands = await client().chat.slashCommands({ conversationId: dm.id });
      expect(commands.length).toBeGreaterThan(0);
      for (const command of commands) {
        expect(command.name).toBe(`/${command.id}`);
        expect(command.description).toBe(`chat.slash.${command.id}`);
      }
      expect(commands.map((c) => c.id)).toContain('clear');
      expect(commands.map((c) => c.id)).not.toContain('compact');
    });

    it('chat.slashCommands: an unknown conversation fails conversation.not_found', async (ctx) => {
      if (!inScope('chat.slashCommands')) ctx.skip();
      expect(await codeOf(client().chat.slashCommands({ conversationId: UNKNOWN }))).toBe(
        'conversation.not_found',
      );
    });
  });
}

/** What the suite reads from the renderer's `features/chat/lib/context-usage.ts` (loaded by path). */
interface ContextUsageLib {
  compactThreshold(
    usage: Pick<ContextUsageEntity, 'limitTokens' | 'autoCompactAt' | 'bufferTokens'>,
  ): number | null;
}

describe('L07 AC 7: the Core threshold equals the UI compactThreshold()', () => {
  it('L07 AC 7: for 1,000,000, 200,000 and 32,000-token windows and every auto-compact setting', async () => {
    const path = resolve(
      import.meta.dirname,
      '../../src/renderer/src/features/chat/lib/context-usage.ts',
    );
    const ui = (await import(/* @vite-ignore */ path)) as ContextUsageLib;
    for (const contextWindow of [1_000_000, 200_000, 32_000]) {
      const limit = { profile: { contextWindow, maxOutput: 64_000 }, agentMaxOutputTokens: null };
      const limitTokens = limitTokensOf(limit);
      const bufferTokens = bufferTokensFor(limitTokens, outputReserveOf(limit));
      for (const autoCompactAt of ['auto', 'off', 0.5, 0.75, 0.9] as const) {
        expect(compactionThreshold(limitTokens, bufferTokens, autoCompactAt)).toBe(
          ui.compactThreshold({ limitTokens, autoCompactAt, bufferTokens }),
        );
      }
    }
  });
});
