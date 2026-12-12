import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KodaClient } from '@koda/contracts/rpc';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import { LEGS, type ContractBackend } from './transport';

/**
 * Shape cases of package T's procedures (L08 §3: `tools.*`, `toolCalls.*`, `shellJobs.*`) on an
 * empty backend: the native catalogue, a definition's detail, the uncovered `deferred` override
 * and the not-found errors of a backend with no session, call or job. Every call goes through the
 * validating client, so inputs and outputs are parsed with the contract schemas. The mock leg
 * runs a case only once the mock Core implements its procedures (`MOCK_IMPLEMENTED`, package R).
 */

const PATHS = [
  'tools.list',
  'tools.get',
  'tools.forSession',
  'tools.setOverride',
  'toolCalls.get',
  'toolCalls.output',
  'shellJobs.list',
  'shellJobs.kill',
  'shellJobs.output',
] as const;

const NATIVES = ['read_file', 'write_file', 'edit_file', 'shell', 'job_output', 'tool_search'];
const SES = 'ses_01JM3T00000000000000000001';
const STP = 'stp_01JM3T00000000000000000001';
const SHJ = 'shj_01JM3T00000000000000000001';
const KEY = '01JM3T000000000000000000K1';

async function codeOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (error) {
    return (error as { code?: string }).code ?? 'unknown';
  }
  return 'ok';
}

for (const leg of LEGS) {
  describe.skipIf(!leg.enabled)(`tools on the ${leg.name} Core (L08 §3)`, () => {
    let backend: ContractBackend | undefined;
    const ready = (): ContractBackend => {
      if (!backend) throw new Error(`the ${leg.name} backend did not start`);
      return backend;
    };
    /** The case runs when the backend is held to every path it calls. */
    const inScope = (...paths: string[]) => paths.every((p) => ready().inScope(p));
    const client = (): KodaClient => ready().client;

    beforeAll(async () => {
      backend = await leg.factory('empty');
    }, 30_000);
    afterAll(async () => {
      await backend?.close();
      backend = undefined;
    });

    it('advertises the nine procedures it serves', async (ctx) => {
      if (!inScope(...PATHS)) ctx.skip();
      const hello = await client().system.hello({
        contractVersion: CONTRACT_VERSION,
        client: { kind: 'dev', version: '1' },
      });
      for (const path of PATHS) expect(hello.capabilities).toContain(`${path}@0.4`);
    });

    it('tools.list and tools.get: the native catalogue with classes, group and input schema', async (ctx) => {
      if (!inScope('tools.list', 'tools.get')) ctx.skip();
      const { items } = await client().tools.list({ origin: 'native', limit: 100 });
      expect(items.map((i) => i.name)).toEqual(expect.arrayContaining(NATIVES));
      for (const item of items) expect(item.origin).toBe('native');
      const detail = await client().tools.get({ name: 'read_file' });
      expect(detail).toMatchObject({ name: 'read_file', group: 'files', enabled: true });
      expect(detail.classes).toContain('read');
      expect(detail.inputSchema).toMatchObject({ type: 'object' });
      expect(await codeOf(client().tools.get({ name: 'no_such_tool' }))).toBe('tool.not_found');
    });

    it('tools.setOverride of `deferred` returns the view and a change seq', async (ctx) => {
      if (!inScope('tools.setOverride', 'tools.get')) ctx.skip();
      const result = await client().tools.setOverride({
        name: 'job_list',
        deferred: true,
        idempotencyKey: KEY,
      });
      expect(result.value).toMatchObject({ name: 'job_list', deferred: true });
      expect(result.changeSeq).toBeGreaterThan(0);
    });

    it('answers the not-found codes for an unknown session, call and job', async (ctx) => {
      if (!inScope(...PATHS)) ctx.skip();
      expect(await codeOf(client().tools.forSession({ sessionId: SES }))).toBe('session.not_found');
      expect(await codeOf(client().toolCalls.get({ stepId: STP }))).toBe('tool.call_not_found');
      expect(await codeOf(client().toolCalls.output({ stepId: STP }))).toBe('tool.call_not_found');
      expect(await codeOf(client().shellJobs.kill({ jobId: SHJ }))).toBe('tool.job_not_found');
      expect(await client().shellJobs.list({ sessionId: SES })).toEqual({
        items: [],
        nextCursor: null,
      });
      const opened = (async () => (await client().shellJobs.output({ jobId: SHJ })).next())();
      expect(await codeOf(opened)).toBe('tool.job_not_found');
    });
  });
}
