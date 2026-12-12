import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { toKodaError } from '@koda/contracts/errors';
import { meta, type KodaClient } from '@koda/contracts/rpc';
import { createInProcessClient } from '../client';
import { openTestCore } from '../testing';

/**
 * The M3 freeze (m3-work-breakdown §2.2): every new procedure (`since: 0.4`) is routed, answers
 * `rpc.not_found` until its package lands, and is not advertised in `capabilities`. A package that
 * serves a procedure removes it from `M3_STUBS` below in the same change.
 */

/** Package S (L06 M3) serves these. */
const SERVED_BY_S = /^(messages|sessions|runs|queue)\.|^conversations\.(fork|switchModel|export)$/;

const M3_STUBS = Object.entries(meta)
  .filter(([path, m]) => m.since === '0.4' && !SERVED_BY_S.test(path))
  .map(([path]) => path);

const CNV = 'cnv_01J0000000000000000000000A';
const SES = 'ses_01J0000000000000000000000A';
const APR = 'apr_01J0000000000000000000000A';
const SHJ = 'shj_01J0000000000000000000000A';
const AGT = 'agt_01J0000000000000000000000A';

let t: ReturnType<typeof openTestCore>;
let client: KodaClient;
beforeEach(() => {
  t = openTestCore();
  client = createInProcessClient(t.core);
});
afterEach(() => t.close());

async function failure(call: () => Promise<unknown>) {
  try {
    await call();
  } catch (error) {
    return toKodaError(error);
  }
  throw new Error('expected the call to fail');
}

describe('M3 stubs', () => {
  it('advertises none of the 50 procedures still stubbed', async () => {
    expect(M3_STUBS).toHaveLength(50);
    const { hello } = await client.system.boot({});
    const advertised = new Set(hello.capabilities.map((c) => c.slice(0, c.lastIndexOf('@'))));
    expect(M3_STUBS.filter((path) => advertised.has(path))).toEqual([]);
  });

  it('answers rpc.not_found for queries and commands with valid input', async () => {
    const calls: (() => Promise<unknown>)[] = [
      () => client.chat.slashCommands({ conversationId: CNV }),
      () => client.tools.list({}),
      () => client.toolCalls.output({ stepId: 'stp_01J0000000000000000000000A' }),
      () => client.shellJobs.list({ sessionId: SES }),
      () => client.guardrails.state({}),
      () => client.guardrails.engageKillSwitch({}),
      () => client.approvals.answer({ approvalId: APR, answer: 'allow-once' }),
      () => client.usage.today({}),
      () => client.status.snapshot({}),
      () => client.needsYou.count({}),
      () => client.system.v1.listRuns({}),
      () => client.test.crash({ process: 'driver' }),
    ];
    for (const call of calls) expect((await failure(call)).code).toBe('rpc.not_found');
  });

  it('opens none of the three stubbed streams', async () => {
    const streams: (() => Promise<unknown>)[] = [
      async () => (await client.shellJobs.output({ jobId: SHJ })).next(),
      async () => (await client.agents.live({})).next(),
      async () =>
        (await client.status.watch({ clientId: AGT, visible: true, focused: true })).next(),
    ];
    for (const open of streams) expect((await failure(open)).code).toBe('rpc.not_found');
  });
});
