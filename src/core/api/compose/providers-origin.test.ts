import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { KodaClient } from '@koda/contracts/rpc';
import { toKodaError } from '@koda/contracts/errors';
import {
  startFakeProviderServer,
  type FakeProviderServer,
} from '../../../../test/fake-provider-http';
import { createInProcessClient, fakeHostBridge, openTestCore, testKeyWrapper } from '../testing';

/**
 * L04 §7, L03 §5.4 over the composed Core: a provider key is bound in the vault to its
 * connection's origin, a base-URL edit cannot carry it elsewhere (from a paired device or from the
 * desktop), and the vault refuses it even if the stored base URL were changed behind the commands.
 */

const KEY = 'sk-proj-ORIGINWIRING-0123456789abcdefXYZ';
const DEVICE = 'device:dev_01JF0000000000000000000000' as const;

let vendor: FakeProviderServer;
let elsewhere: FakeProviderServer;
beforeAll(async () => {
  vendor = await startFakeProviderServer();
  elsewhere = await startFakeProviderServer();
});
afterAll(async () => {
  await vendor.close();
  await elsewhere.close();
});

let t: ReturnType<typeof openTestCore> | undefined;
afterEach(() => {
  t?.close();
  t = undefined;
});

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return toKodaError(error);
  }
  throw new Error('expected a failure');
}

async function keyForm(client: KodaClient, value: string): Promise<string> {
  const form = await client.secrets.createForm({
    purposeKey: 'providers.add.title',
    fields: [{ name: 'key', label: 'Key', kind: 'secret', required: true, secretKind: 'api-key' }],
    target: { kind: 'provider-credential' },
  });
  await client.secrets.submitRequested({ requestId: form.value.requestId, value });
  return form.value.requestId;
}

describe('provider key origin binding over the composed Core (L04 §7)', () => {
  it('binds at claim; device and desktop cannot move the key; the vault refuses a moved URL', async () => {
    t = openTestCore({ safeMode: false }, undefined, {
      ports: {
        hostBridge: fakeHostBridge({ 'os.confirm': () => ({ confirmed: true }) }),
        keyWrapper: testKeyWrapper(),
        network: { testProviderBase: vendor.url },
      },
    });
    const core = t;
    const desktop = createInProcessClient(core.core);
    const device = createInProcessClient(core.core, DEVICE);
    await desktop.vault.setup({ method: 'passphrase', passphrase: 'origin pass phrase one' });
    const openai = (await desktop.providers.list({})).find((p) => p.brand === 'openai');
    if (!openai) throw new Error('brand rows not seeded');
    const cred = (
      await desktop.providers.addCredential({
        connectionId: openai.id,
        kind: 'api-key',
        label: 'Work',
        secretFormId: await keyForm(desktop, KEY),
      })
    ).value;
    const tested = (await desktop.providers.test({ credentialId: cred.id })).value;
    expect(tested.ok).toBe(true);

    // The test build sends the brand's requests to the fake vendor: the key is bound to it.
    const db = core.core.db.conn;
    const secret = db
      .prepare(
        `select s.allowed_origins from secrets s join provider_credentials c
           on c.secret_id = s.id where c.id = ?`,
      )
      .pluck()
      .get(cred.id);
    expect(JSON.parse(String(secret))).toEqual([vendor.url]);

    const moved = `${elsewhere.url}/v1`;
    // A paired device cannot edit a connection at all (local-only).
    expect(
      (await failure(device.providers.updateConnection({ id: openai.id, baseUrl: moved }))).code,
    ).toBe('rpc.forbidden');
    // The desktop is told to re-enter the key; nothing is re-bound silently.
    expect(
      (await failure(desktop.providers.updateConnection({ id: openai.id, baseUrl: moved }))).code,
    ).toBe('provider.key_origin_changed');
    expect(
      db.prepare('select base_url from provider_connections where id = ?').pluck().get(openai.id),
    ).toBeNull();

    // Defence in depth: a base URL changed behind the commands (an import, a bug) still cannot
    // take the key with it; the vault refuses the resolve and nothing reaches the other origin.
    db.prepare('update provider_connections set base_url = ? where id = ?').run(moved, openai.id);
    const out = (await desktop.providers.test({ credentialId: cred.id })).value;
    expect(out.ok ? 'ok' : out.error.code).toBe('secret.origin_mismatch');
    expect(JSON.stringify(elsewhere.requests)).not.toContain(KEY);
    const audit = db
      .prepare("select count(*) from events where name = 'secret.origin_mismatch'")
      .pluck()
      .get();
    expect(audit).toBe(1);
  });
});
