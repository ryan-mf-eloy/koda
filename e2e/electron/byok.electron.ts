import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { expect, test, type ElectronApplication } from '@playwright/test';
import {
  defaultRoutes,
  startFakeProviderServer,
  type FakeProviderServer,
  type FakeRoute,
} from '../../test/fake-provider-http';
import { launch, mainWindow, rpc } from './launch';

/**
 * M2 exit gate "BYOK works on its own" (M2 breakdown §4; L04 §5.2–§5.5, §5.8): in the packaged
 * test build, with `KODA_TEST_PROVIDER_BASE` pointing every brand at the fake provider server, a
 * key saved through the Secure Form is tested, its models sync, one becomes the chat default, and
 * a one-token connection test writes exactly one ledger row. No screen calls these procedures
 * yet, so the case drives them through main's test-build RPC port (`src/main/test-rpc.ts`), a
 * window-type port like the renderer's.
 */

const KEY = 'sk-proj-E2EBYOKCANARY-0123456789ABCDEF';

/** Two current OpenAI models of the bundled catalogue, so the first sync enables them (§5.4). */
const KNOWN_OPENAI: FakeRoute = (r) =>
  r.method === 'GET' && r.path.split('?')[0] === '/v1/models'
    ? {
        status: 200,
        json: {
          object: 'list',
          data: [
            { id: 'gpt-5.5', object: 'model', created: 0, owned_by: 'openai' },
            { id: 'gpt-5.4-mini', object: 'model', created: 0, owned_by: 'openai' },
          ],
        },
      }
    : undefined;

interface Provider {
  id: string;
  brand: string;
  status: string;
  maskedKey: string | null;
}
interface Model {
  id: string;
  slug: string;
  enabled: boolean;
}
type Result<T> = { value: T; changeSeq: number };

let app: ElectronApplication;
let server: FakeProviderServer;
let dataDir: string;

async function keyForm(): Promise<string> {
  const form = await rpc<Result<{ requestId: string }>>(app, 'secrets.createForm', {
    purposeKey: 'providers.add.title',
    fields: [{ name: 'key', label: 'Key', kind: 'secret', required: true, secretKind: 'api-key' }],
    target: { kind: 'provider-credential' },
  });
  await rpc(app, 'secrets.submitRequested', { requestId: form.value.requestId, value: KEY });
  return form.value.requestId;
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) return filesUnder(path);
    return stat.isFile() ? [path] : [];
  });
}

test.beforeAll(async () => {
  server = await startFakeProviderServer([KNOWN_OPENAI, ...defaultRoutes]);
  dataDir = mkdtempSync(join(tmpdir(), 'koda-e2e-byok-'));
  app = await launch(dataDir, { KODA_TEST_PROVIDER_BASE: server.url });
  await mainWindow(app);
});

test.afterAll(async () => {
  await app?.close();
  await server?.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test('BYOK works on its own: key, test, sync, chat default, one ledger row', async () => {
  test.setTimeout(90_000);
  const vault = await rpc<{ state: string }>(app, 'vault.status');
  if (vault.state !== 'unlocked') {
    await rpc(app, 'vault.setup', { method: 'passphrase', passphrase: 'correct horse battery' });
  }

  // Onboarding's draft test, then the saved key (L04 §5.2, §5.5).
  const draft = await rpc<Result<{ ok: boolean; models?: number }>>(app, 'providers.test', {
    draft: { brand: 'openai', kind: 'api-key', secretFormId: await keyForm() },
  });
  expect(draft.value).toMatchObject({ ok: true, models: 2 });
  const providers = await rpc<Provider[]>(app, 'providers.list');
  const openai = providers.find((p) => p.brand === 'openai');
  if (!openai) throw new Error('no openai row');
  const saved = await rpc<Result<{ id: string; masked: string }>>(app, 'providers.addCredential', {
    connectionId: openai.id,
    kind: 'api-key',
    label: 'Work',
    secretFormId: await keyForm(),
  });
  expect(saved.value.masked).toBe('sk-proj-…CDEF');
  const tested = await rpc<Result<{ ok: boolean }>>(app, 'providers.test', {
    credentialId: saved.value.id,
  });
  expect(tested.value.ok).toBe(true);

  // Sync: both current catalogue models are enabled on the first sync (§5.4).
  await rpc(app, 'providers.syncModels', { connectionId: openai.id });
  const models = await rpc<Model[]>(app, 'providers.models', { connectionId: openai.id });
  expect(
    models
      .filter((m) => m.enabled)
      .map((m) => m.slug)
      .sort(),
  ).toEqual(['gpt-5.4-mini', 'gpt-5.5']);
  const chat = models.find((m) => m.slug === 'gpt-5.5');
  if (!chat) throw new Error('gpt-5.5 not listed');
  const defaults = await rpc<Result<{ chat: string | null }>>(app, 'providers.setDefault', {
    role: 'chat',
    modelId: chat.id,
  });
  expect(defaults.value.chat).toBe(chat.id);
  const listed = (await rpc<Provider[]>(app, 'providers.list')).find((p) => p.id === openai.id);
  expect(listed).toMatchObject({ status: 'connected', maskedKey: 'sk-proj-…CDEF' });

  // A custom OpenAI-compatible endpoint without `/models` is tested with one generation (§5.5):
  // the only M2 path that spends a token, and it writes exactly one ledger row.
  const custom = await rpc<Result<{ id: string }>>(app, 'providers.addConnection', {
    kind: 'custom',
    name: 'Fake custom',
    baseUrl: `${server.url}/v1`,
  });
  const key = await rpc<Result<{ id: string }>>(app, 'providers.addCredential', {
    connectionId: custom.value.id,
    kind: 'api-key',
    label: 'Custom',
    secretFormId: await keyForm(),
  });
  await rpc(app, 'providers.syncModels', { connectionId: custom.value.id });
  const [first] = await rpc<Model[]>(app, 'providers.models', { connectionId: custom.value.id });
  if (!first) throw new Error('the custom endpoint listed nothing');
  await rpc(app, 'providers.setModelEnabled', { modelId: first.id, enabled: true });
  await rpc(app, 'providers.updateConnection', {
    id: custom.value.id,
    baseUrl: `${server.url}/nolist/v1`,
  });
  const oneToken = await rpc<Result<{ ok: boolean; models?: number }>>(app, 'providers.test', {
    credentialId: key.value.id,
  });
  expect(oneToken.value).toMatchObject({ ok: true, models: 0 });

  const db = new Database(join(dataDir, 'koda.db'), { readonly: true });
  try {
    const rows = db
      .prepare(
        `select purpose, source, provider_id, credential_id, model_id, calls from usage_events`,
      )
      .all();
    expect(rows).toEqual([
      {
        purpose: 'connection-test',
        source: 'api',
        provider_id: custom.value.id,
        credential_id: key.value.id,
        model_id: first.id,
        calls: 1,
      },
    ]);
  } finally {
    db.close();
  }

  // Canary (L03 §5.6): the key reached the vendor only as the bearer token, and no file in the
  // data dir (database, logs) holds it in clear.
  for (const request of server.requests) {
    const { authorization, ...rest } = request.headers;
    expect(JSON.stringify([request.path, request.body, rest])).not.toContain(KEY);
    if (authorization !== undefined) expect(authorization).toBe(`Bearer ${KEY}`);
  }
  for (const file of filesUnder(dataDir)) {
    expect(readFileSync(file).includes(Buffer.from(KEY)), file).toBe(false);
  }
});
