import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { KodaClient } from '@koda/contracts/rpc';
import {
  OPENAI_LIST,
  defaultRoutes,
  startFakeProviderServer,
  type FakeProviderServer,
  type FakeRoute,
} from '../../../../test/fake-provider-http';
import {
  connectFakeOllama,
  createInProcessClient,
  fakeHostBridge,
  openTestCore,
  testKeyWrapper,
} from '../testing';

/**
 * model-policy over the composed Core (M2 breakdown §2.5): the real `policyDirectoryOf` over the
 * providers directory, driven through public procedures against the fake provider server. The
 * module's unit tests use a fake directory; these cases prove the same ACs hold in the wiring.
 */

const KEY = 'sk-proj-POLICYWIRING-0123456789abcdefWXYZ';

/** OpenAI's list with two current slugs of the bundled catalogue; `gpt-5.5` is a flagship. */
const KNOWN_OPENAI: FakeRoute = (r) =>
  r.method === 'GET' && r.path.split('?')[0] === '/v1/models'
    ? {
        status: 200,
        json: {
          ...OPENAI_LIST,
          data: ['gpt-5.5', 'gpt-5.4-mini'].map((id) => ({
            id,
            object: 'model',
            created: 0,
            owned_by: 'openai',
          })),
        },
      }
    : undefined;

let server: FakeProviderServer;
beforeAll(async () => {
  server = await startFakeProviderServer([KNOWN_OPENAI, ...defaultRoutes]);
});
afterAll(() => server.close());

let t: ReturnType<typeof openTestCore> | undefined;
afterEach(() => {
  t?.close();
  t = undefined;
});

function open() {
  t = openTestCore({}, undefined, {
    ports: {
      hostBridge: fakeHostBridge({ 'os.confirm': () => ({ confirmed: true }) }),
      keyWrapper: testKeyWrapper(),
      network: { testProviderBase: server.url },
    },
  });
  return createInProcessClient(t.core);
}

async function keyForm(client: KodaClient): Promise<string> {
  const form = await client.secrets.createForm({
    purposeKey: 'providers.add.title',
    fields: [{ name: 'key', label: 'Key', kind: 'secret', required: true, secretKind: 'api-key' }],
    target: { kind: 'provider-credential' },
  });
  await client.secrets.submitRequested({ requestId: form.value.requestId, value: KEY });
  return form.value.requestId;
}

/** Connects the seeded OpenAI row with a key; its first sync enables both listed models. */
async function connectOpenAi(client: KodaClient): Promise<string> {
  const openai = (await client.providers.list({})).find((p) => p.brand === 'openai');
  if (!openai) throw new Error('brand rows not seeded');
  const cred = (
    await client.providers.addCredential({
      connectionId: openai.id,
      kind: 'api-key',
      label: 'Work',
      secretFormId: await keyForm(client),
    })
  ).value;
  expect((await client.providers.test({ credentialId: cred.id })).value).toMatchObject({
    ok: true,
  });
  await client.providers.syncModels({ connectionId: openai.id });
  return openai.id;
}

describe('model-policy over the composed Core (L04 §5.8)', () => {
  it('L04 AC 22: removing the connection of the chat default re-resolves chat to the first flagship of another connected connection', async () => {
    const client = open();
    await client.vault.setup({ method: 'passphrase', passphrase: 'policy wiring pass phrase' });
    const ollama = await connectFakeOllama(client, server.url);
    // The first connected connection sets `chat` and `coding` (R99).
    await expect.poll(async () => (await client.providers.defaults({})).chat).toBe(ollama.modelId);
    const openai = await connectOpenAi(client);
    expect((await client.providers.defaults({})).chat).toBe(ollama.modelId);

    await client.providers.removeConnection({ id: ollama.providerId, force: true });

    const after = await client.providers.defaults({});
    expect(after.chat).toBe(`${openai}:gpt-5.5`);
    expect(after.coding).toBe(`${openai}:gpt-5.5`);
  }, 60_000);
});
