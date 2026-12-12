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

/** Package G (L09 policy) serves these (m3-work-breakdown §3 G). */
const SERVED_BY_G = new Set([
  'guardrails.rules',
  'guardrails.egress',
  'guardrails.enforcement',
  'guardrails.explain',
  'guardrails.audit',
  'guardrails.createRule',
  'guardrails.updateRule',
  'guardrails.deleteRule',
  'guardrails.confirmRule',
  'guardrails.addEgressHost',
  'guardrails.removeEgressHost',
  'guardrails.clearFileTaint',
]);

const M3_STUBS = Object.entries(meta)
  .filter(([path, m]) => m.since === '0.4' && !SERVED_BY_G.has(path))
  .map(([path]) => path);

const CNV = 'cnv_01J0000000000000000000000A';
const RUN = 'run_01J0000000000000000000000A';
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
  it('advertises none of the 75 new procedures not yet served', async () => {
    expect(M3_STUBS).toHaveLength(75 - SERVED_BY_G.size);
    const { hello } = await client.system.boot({});
    const advertised = new Set(hello.capabilities.map((c) => c.slice(0, c.lastIndexOf('@'))));
    expect(M3_STUBS.filter((path) => advertised.has(path))).toEqual([]);
  });

  it('answers rpc.not_found for queries and commands with valid input', async () => {
    const calls: (() => Promise<unknown>)[] = [
      () => client.messages.list({ conversationId: CNV }),
      () => client.sessions.send({ conversationId: CNV, text: 'hi', delivery: 'queue' }),
      () => client.runs.stop({ runId: RUN }),
      () => client.queue.continue({ conversationId: CNV }),
      () => client.conversations.fork({ fromMessageId: 'msg_01J0000000000000000000000A' }),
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

  it('opens none of the four new streams', async () => {
    const streams: (() => Promise<unknown>)[] = [
      async () => (await client.sessions.events({ conversationId: CNV })).next(),
      async () => (await client.shellJobs.output({ jobId: SHJ })).next(),
      async () => (await client.agents.live({})).next(),
      async () =>
        (await client.status.watch({ clientId: AGT, visible: true, focused: true })).next(),
    ];
    for (const open of streams) expect((await failure(open)).code).toBe('rpc.not_found');
  });
});
