import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setImmediate as tick } from 'node:timers/promises';
import { tableForm } from '../../../../test/fixtures/agent-validation-table';
import {
  defaultRoutes,
  startFakeProviderServer,
  type FakeProviderServer,
} from '../../../../test/fake-provider-http';
import { tempDir } from '../../kernel/testing';
import {
  connectFakeOllama,
  createInProcessClient,
  fakeHostBridge,
  fakeOsUser,
  openTestCore,
  testKeyWrapper,
} from '../testing';

/** A chat through the real scheduler, native runtime, SDK and ledger. No vendor connection. */
let server: FakeProviderServer;
beforeAll(async () => {
  server = await startFakeProviderServer([...defaultRoutes]);
});
afterAll(() => server.close());

let cleanup: (() => void) | undefined;
afterEach(() => cleanup?.());

const response = { stream: [{ text: 'complete' }], usage: { input: 20, output: 3 } };
const limit = (retryAfterS: number) => ({ error: { kind: 'rate_limit', retryAfterS } });
const timeout = { error: { kind: 'timeout' } };

async function open(turns: object[]) {
  const home = tempDir('koda-routing-home-');
  const t = openTestCore({}, undefined, {
    ports: {
      hostBridge: fakeHostBridge({ 'vault.anchorRead': () => ({ unsupported: true }) }),
      keyWrapper: testKeyWrapper(),
      osUser: fakeOsUser({ homeDir: home.path }),
      network: { testProviderBase: server.url },
    },
  });
  cleanup = () => {
    t.close();
    home.cleanup();
  };
  const client = createInProcessClient(t.core);
  await client.vault.setup({ method: 'passphrase', passphrase: 'routing integration fixture' });
  const primary = await connectFakeOllama(client, server.url);
  await client.test.fakeModel.load({ connectionId: primary.providerId, script: { turns } });
  const form = tableForm(primary.providerId, { modelId: primary.modelId });
  const agent = (await client.agents.create({ form })).value;
  const dm = (await client.conversations.create({ kind: 'dm', agentIds: [agent.id] })).value;
  const db = t.core.db.conn;
  const clock = t.clock;
  const ledger = (runId: string) =>
    db
      .prepare("select * from usage_events where run_id = ? and purpose = 'chat' order by rowid")
      .all(runId);
  const row = (runId: string) => db.prepare('select * from runs where id = ?').get(runId);
  const send = async () => {
    const sent = await client.sessions.send({
      conversationId: dm.id,
      text: 'hello',
      uploadIds: [],
      delivery: 'queue',
    });
    clock.advance(0);
    await tick();
    return sent.value.runId;
  };
  return { client, agent, primary, db, clock, ledger, row, send };
}

describe('native chat retries on a composed Core', () => {
  it('L04 §7: a rejected request fails once without sending the vendor error to stderr', async () => {
    const h = await open([{ error: { kind: 'context_length' } }, response]);
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const run = await h.send();
      await expect
        .poll(() => h.row(run))
        .toMatchObject({ status: 'failed', error_code: 'provider.context_overflow' });
      expect(stderr).not.toHaveBeenCalled();
      expect(h.ledger(run)).toHaveLength(1);
    } finally {
      stderr.mockRestore();
    }
  });

  it('L04 AC 10: the server delay replaces the first jitter interval', async () => {
    const h = await open([limit(2), response]);
    const run = await h.send();
    await expect.poll(() => h.ledger(run).length).toBe(1);
    h.clock.advance(1_999);
    await tick();
    expect(h.ledger(run)).toHaveLength(1);
    h.clock.advance(1);
    await expect.poll(() => h.row(run)).toMatchObject({ status: 'completed' });
    expect(h.ledger(run)).toMatchObject([{ status: 'error' }, { status: 'ok' }]);
    const ids = (sql: string) => h.db.prepare(sql).pluck().all(run);
    const events = ids(
      "select json_extract(payload, '$.usageEventId') from session_events where run_id = ? and type = 'usage.recorded' order by seq",
    );
    expect(events).toEqual(
      ids("select id from usage_events where run_id = ? and purpose = 'chat' order by rowid"),
    );
  });

  it('L04 AC 10: a 120 second reset parks a run with no fallback immediately', async () => {
    const h = await open([limit(120), response]);
    const run = await h.send();
    await expect.poll(() => h.ledger(run).length).toBe(1);
    await tick();
    expect(h.row(run)).toMatchObject({
      status: 'held',
      hold_reason: 'usage-limit',
      hold_until: h.clock.now() + 120_000,
    });
    expect(h.ledger(run)).toHaveLength(1);
  });

  it('L04 AC 27: disabling retries fails a timeout with its original code', async () => {
    const h = await open([timeout, response]);
    await h.client.settings.set({ key: 'providers.maxRetries', value: 0 });
    const run = await h.send();
    await expect.poll(() => h.ledger(run).length).toBe(1);
    await tick();
    expect(h.row(run)).toMatchObject({ status: 'failed', error_code: 'provider.timeout' });
    expect(h.ledger(run)).toHaveLength(1);
  });
});
