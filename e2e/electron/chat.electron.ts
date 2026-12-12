import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import {
  defaultRoutes,
  startFakeProviderServer,
  type FakeProviderServer,
  type FakeReply,
  type FakeRoute,
} from '../../test/fake-provider-http';
import { launch, mainWindow, rpc, supervisor } from './launch';

/**
 * M3 exit gate, the chat through the real UI on the real Core (L06 §5, L09 §5.8, L28 §5.6):
 * "chat with approval" — a message sent from the composer streams a reply; a tool call asks in
 * the pending card, Allow once runs it and the run completes — and "reload the window during a
 * run" — the same Core keeps the run, and the transcript resumes from the session stream. The
 * model is the fake provider server (OpenAI-compatible chat completions), scripted per test.
 */

const PASS = 'chat e2e pass phrase';
const replies: FakeReply[] = [];
// Run steps declare tools; other model calls (titles) get the server's default answer.
const scripted: FakeRoute = (r) =>
  r.method === 'POST' && r.path.endsWith('/chat/completions') && r.body.includes('"tools"')
    ? replies.shift()
    : undefined;

let app: ElectronApplication;
let page: Page;
let server: FakeProviderServer;
let dataDir: string;
let conversationId: string;

const line = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
const base = { id: 'c', object: 'chat.completion.chunk', created: 0, model: 'fake' };
const SSE = { 'content-type': 'text/event-stream' };

function text(parts: readonly string[], pause?: { chunks: number; until: Promise<unknown> }) {
  return {
    status: 200,
    headers: SSE,
    chunks: [
      ...parts.map((content, i) =>
        line({
          ...base,
          choices: [{ index: 0, delta: i === 0 ? { role: 'assistant', content } : { content } }],
        }),
      ),
      line({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }),
      'data: [DONE]\n\n',
    ],
    ...(pause ? { pause } : {}),
  } satisfies FakeReply;
}

function toolCall(name: string, args: Record<string, unknown>): FakeReply {
  return {
    status: 200,
    headers: SSE,
    chunks: [
      line({
        ...base,
        choices: [
          {
            index: 0,
            delta: {
              role: 'assistant',
              tool_calls: [
                {
                  index: 0,
                  id: 'call_1',
                  type: 'function',
                  function: { name, arguments: JSON.stringify(args) },
                },
              ],
            },
            finish_reason: null,
          },
        ],
      }),
      line({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }),
      'data: [DONE]\n\n',
    ],
  };
}

test.beforeAll(async () => {
  server = await startFakeProviderServer([scripted, ...defaultRoutes]);
  dataDir = mkdtempSync(join(tmpdir(), 'koda-e2e-chat-'));
  app = await launch(dataDir, { KODA_TEST_PROVIDER_BASE: server.url });
  page = await mainWindow(app);
  await rpc(app, 'vault.setup', { method: 'passphrase', passphrase: PASS });
  // A reload re-reads the onboarding state: mark it done so the window stays on the chat.
  await rpc(app, 'onboarding.complete', {
    skipped: true,
    idempotencyKey: '01JM0CK00000000000000E2E01',
  });
  const connection = await rpc<{ value: { id: string } }>(app, 'providers.addConnection', {
    kind: 'local',
    brand: 'ollama',
    name: 'Fake Ollama',
    baseUrl: server.url,
  });
  const credential = await rpc<{ value: { id: string } }>(app, 'providers.addCredential', {
    connectionId: connection.value.id,
    kind: 'local',
    label: 'Local',
  });
  await rpc(app, 'providers.test', { credentialId: credential.value.id });
  await rpc(app, 'providers.syncModels', { connectionId: connection.value.id });
  const models = await rpc<{ id: string; enabled: boolean }[]>(app, 'providers.models', {
    connectionId: connection.value.id,
  });
  const model = models.find((m) => m.enabled);
  if (!model) throw new Error('the fake server listed no enabled model');
  const agent = await rpc<{ value: { id: string } }>(app, 'agents.create', {
    form: {
      templateId: null,
      name: 'Rhea',
      role: 'Helper',
      description: '',
      mascot: { seed: 'rhea', shape: 'circle', hue: 'moss', accessory: 'none' },
      providerId: connection.value.id,
      modelId: model.id,
      effort: 'medium',
      instructions: 'Do what the user asks with the tools you have, then say done.',
      tools: [],
      skills: [],
      disabledSkills: [],
      knowledge: [],
      permissions: {
        mode: 'ask',
        canSendMessages: false,
        canSpendMoney: false,
        canDeleteFiles: false,
        canPublish: false,
        audience: 'only-me',
      },
    },
  });
  const dm = await rpc<{ value: { id: string } }>(app, 'conversations.create', {
    kind: 'dm',
    agentIds: [agent.value.id],
  });
  conversationId = dm.value.id;
});

test.afterAll(async () => {
  await app?.close();
  await server?.close();
  rmSync(dataDir, { recursive: true, force: true });
});

/** What main's quit gate knows of the Core's runs (pushed by the Core, debounced 250 ms). */
function runningRuns(): Promise<number | undefined> {
  return app.evaluate(
    () =>
      (globalThis as { kodaSupervisor?: { activity?: { runningRuns: number } } }).kodaSupervisor
        ?.activity?.runningRuns,
  );
}

const composer = () => page.getByPlaceholder(/^Message Rhea/);
const transcript = () => page.getByRole('main');

async function openChat(): Promise<void> {
  await page.evaluate((id) => {
    window.location.hash = `#/chat/${id}`;
  }, conversationId);
  await expect(composer()).toBeVisible({ timeout: 20_000 });
}

test('chat with approval: the reply streams, write_file asks, Allow once runs it and the run completes', async () => {
  test.setTimeout(120_000);
  await openChat();
  replies.push(text(['Hello ', 'from ', 'Rhea.']));
  await composer().fill('hi');
  await page.keyboard.press('Enter');
  await expect(transcript().getByText('Hello from Rhea.')).toBeVisible({ timeout: 30_000 });

  replies.push(
    toolCall('write_file', { path: 'notes.md', content: '# Notes\n' }),
    text(['Done: ', 'notes.md ', 'is written.']),
  );
  await composer().fill('please write notes');
  await page.keyboard.press('Enter');
  const card = page.getByLabel(/Rhea needs a decision/);
  await expect(card).toBeVisible({ timeout: 30_000 });
  await card.getByRole('button', { name: 'Answer' }).click();
  // The option's label is the renderer's `pending.option.allow-once` once it translates the
  // Core's approval decision blocks (R128; renderer follow-up): either form is the option.
  await page
    .getByRole('button', { name: /Allow once|pending\.option\.allow-once/ })
    .first()
    .click();
  await expect(transcript().getByText('Done: notes.md is written.')).toBeVisible({
    timeout: 30_000,
  });
  await expect(card).toBeHidden();
  // The quit gate would ask about a running run: wait until the Core reported none.
  await expect.poll(runningRuns, { timeout: 10_000 }).toBe(0);
});

test('reload the window during a run: same Core, the transcript resumes from the stream', async () => {
  test.setTimeout(120_000);
  await openChat();
  const before = await supervisor(app);
  let release!: () => void;
  const until = new Promise<void>((r) => (release = r));
  replies.push(text(['First half, ', 'second half.'], { chunks: 1, until }));
  await composer().fill('tell me in two halves');
  await page.keyboard.press('Enter');
  await expect(transcript().getByText('First half,')).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(composer()).toBeVisible({ timeout: 30_000 });
  // The partial reply is rebuilt from the Core after the reload, then the rest streams in.
  await expect(transcript().getByText('First half,')).toBeVisible({ timeout: 30_000 });
  release();
  await expect(transcript().getByText('First half, second half.')).toBeVisible({
    timeout: 30_000,
  });
  const after = await supervisor(app);
  expect(after.pid).toBe(before.pid);
  expect(after.coreEpoch).toBe(before.coreEpoch);
  await expect.poll(runningRuns, { timeout: 10_000 }).toBe(0);
});
