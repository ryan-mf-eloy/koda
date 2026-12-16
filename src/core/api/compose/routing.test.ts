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
  const primaryRow = (await client.providers.list({})).find((p) => p.id === primary.providerId);
  const credential = primaryRow?.credentials.find((c) => c.isDefault);
  if (!credential) throw new Error('Missing local credential');
  const second = async () => {
    const other = (
      await client.providers.addCredential({
        connectionId: primary.providerId,
        kind: 'local',
        label: 'Extra',
      })
    ).value;
    expect((await client.providers.test({ credentialId: other.id })).value.ok).toBe(true);
    return other;
  };
  return {
    client,
    agent,
    primary,
    db,
    clock,
    ledger,
    row,
    send,
    credential,
    second,
    write: t.core.db.write,
  };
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

const billing = { error: { kind: 'billing' } };

describe('native credential selection and recovery', () => {
  it('L04 AC 14: a pin selects the ledger credential independently of the default', async () => {
    const h = await open([response]);
    const other = await h.second();
    await h.client.agents.update({
      id: h.agent.id,
      rev: h.agent.rev,
      patch: { credentialId: other.id },
    });
    const run = await h.send();
    await expect.poll(() => h.row(run)).toMatchObject({ status: 'completed' });
    expect(h.ledger(run)).toMatchObject([{ credential_id: other.id }]);
  });

  it('L04 AC 27: auth holds the run and marks its credential until that credential tests OK', async () => {
    const h = await open([{ error: { kind: 'auth' } }, response]);
    const run = await h.send();
    await expect.poll(() => h.ledger(run).length).toBe(1);
    await tick();
    expect(h.row(run)).toMatchObject({ status: 'held', hold_reason: 'credentials' });
    const cred = h.db
      .prepare('select status, last_error from provider_credentials where id = ?')
      .get(h.credential.id);
    expect(cred).toEqual({ status: 'error', last_error: 'provider.auth_failed' });
    h.clock.advance(60_000);
    await tick();
    expect(h.ledger(run)).toHaveLength(1);
    expect((await h.client.providers.test({ credentialId: h.credential.id })).value.ok).toBe(true);
    h.clock.advance(5_000);
    await expect.poll(() => h.row(run)).toMatchObject({ status: 'completed' });
  });

  it('L04 AC 39, L06 AC 69: an unknown reset waits for Retry or a successful test of the billed credential only', async () => {
    const h = await open([billing, response, billing, response]);
    const other = await h.second();
    const first = await h.send();
    await expect
      .poll(() => h.row(first))
      .toMatchObject({ status: 'held', hold_reason: 'usage-limit', hold_until: null });
    await h.client.runs.resume({ runId: first });
    h.clock.advance(0);
    await expect.poll(() => h.row(first)).toMatchObject({ status: 'completed' });
    const next = await h.send();
    await expect
      .poll(() => h.row(next))
      .toMatchObject({ status: 'held', hold_reason: 'usage-limit', hold_until: null });
    await h.client.providers.test({ credentialId: other.id });
    h.clock.advance(60_000);
    expect(h.row(next)).toMatchObject({ status: 'held', hold_reason: 'usage-limit' });
    await h.client.providers.test({ credentialId: h.credential.id });
    expect(h.row(next)).toMatchObject({ status: 'queued' });
    h.clock.advance(0);
    await expect.poll(() => h.row(next)).toMatchObject({ status: 'completed' });
  });

  it('L10 AC 21: disconnection and unavailable models remain unsendable', async () => {
    const h = await open([response]);
    h.write((tx) =>
      tx.conn
        .prepare('update provider_connections set enabled = 0 where id = ?')
        .run(h.primary.providerId),
    );
    await expect(h.send()).rejects.toMatchObject({ code: 'agent.no_model' });
    h.write((tx) => {
      tx.conn
        .prepare('update provider_connections set enabled = 1 where id = ?')
        .run(h.primary.providerId);
      tx.conn.prepare('update models set available = 0 where id = ?').run(h.primary.modelId);
    });
    await expect(h.send()).rejects.toMatchObject({ code: 'agent.no_model' });
  });

  it('L04 AC 40: removing the default holds an unpinned chat until the user explicitly selects a replacement', async () => {
    const h = await open([response]);
    const other = await h.second();
    await h.client.providers.removeCredential({ id: h.credential.id });
    const run = await h.send();
    h.clock.advance(5_000);
    await tick();
    expect(h.row(run)).toMatchObject({ status: 'held', hold_reason: 'credentials' });
    expect(h.ledger(run)).toHaveLength(0);
    await h.client.providers.setDefaultCredential({
      connectionId: h.primary.providerId,
      credentialId: other.id,
    });
    h.clock.advance(5_000);
    await expect.poll(() => h.row(run)).toMatchObject({ status: 'completed' });
    expect(h.ledger(run)).toMatchObject([{ credential_id: other.id }]);
  });
});
