import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import Database from 'better-sqlite3';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import {
  defaultRoutes,
  startFakeProviderServer,
  type FakeProviderServer,
  type FakeReply,
  type FakeRoute,
} from '../../test/fake-provider-http';
import { keepInBackground, quitAfterResetHold } from './background-quit';
import { chatTargets, verifyDeepLinks, verifyRenderedLinks } from './deep-links';
import { observeImages, prepareImage, seedTaintedSession } from './image-fixture';
import { desktopHome, launch, mainWindow, rpc, supervisor } from './launch';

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
let closed = false;
let page: Page;
let server: FakeProviderServer;
let dataDir: string;
let conversationId: string;
let homeDir: string;
let outputDir: string;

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

async function launchChat(profile?: string, args?: string[]) {
  app = await launch(
    dataDir,
    { ...desktopHome(homeDir), KODA_TEST_PROVIDER_BASE: server.url },
    profile,
    args,
  );
  closed = false;
  app.once('close', () => {
    closed = true;
  });
  page = await mainWindow(app);
}

test.beforeEach(async () => {
  replies.length = 0;
  server = await startFakeProviderServer([scripted, ...defaultRoutes]);
  dataDir = mkdtempSync(join(tmpdir(), 'koda-e2e-chat-'));
  homeDir = mkdtempSync(join(tmpdir(), 'koda-chat-home-'));
  await launchChat();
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
  const agent = await rpc<{ value: { id: string; storage: { outputDir: string } } }>(
    app,
    'agents.create',
    {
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
    },
  );
  const dm = await rpc<{ value: { id: string } }>(app, 'conversations.create', {
    kind: 'dm',
    agentIds: [agent.value.id],
  });
  conversationId = dm.value.id;
  outputDir = agent.value.storage.outputDir;
});

test.afterEach(async () => {
  if (!closed) await app?.close();
  await server?.close();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(homeDir, { recursive: true, force: true });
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
  // The renderer translates the message keys of the Core's approval blocks: the option reads
  // "Allow once", never `pending.option.allow-once`.
  await page
    .getByRole('button', { name: /Allow once/ })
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

test('L06 AC 21, 22, 24, 28 and 46: rewind protects an external edit, then clear keeps history searchable', async () => {
  test.setTimeout(100_000);
  await openChat();
  expect(realpathSync(outputDir).startsWith(realpathSync(homeDir) + sep)).toBe(true);
  const file = join(outputDir, 'draft.txt');
  replies.push(
    toolCall('write_file', { path: 'draft.txt', content: 'created here' }),
    text(['The draft is ready.']),
  );
  await composer().fill('write a draft');
  await page.keyboard.press('Enter');
  const card = page.getByLabel(/Rhea needs a decision/);
  await card.getByRole('button', { name: 'Answer' }).click();
  await page
    .getByRole('button', { name: /Allow once/ })
    .first()
    .click();
  const log = page.getByRole('log');
  await expect(log.getByText('The draft is ready.')).toBeVisible({ timeout: 30_000 });
  await expect.poll(runningRuns).toBe(0);
  expect(readFileSync(file, 'utf8')).toBe('created here');
  writeFileSync(file, 'first external edit');
  const first = await rpc<{ asOf: { sessionId: string } }>(app, 'messages.list', {
    conversationId,
    limit: 50,
  });
  const sent = log.getByRole('article').filter({ hasText: 'write a draft' });
  const messageId = await sent.getAttribute('data-message-id');
  if (!messageId) throw new Error('missing message id');
  await sent.hover();
  await sent.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Rewind to here' }).click();
  const dialog = page.getByRole('dialog');
  const restore = dialog.getByRole('checkbox', { name: 'Restore files' });
  await expect(restore).not.toBeChecked();
  await restore.click();
  await dialog.getByRole('button', { name: 'Restore files and rewind' }).click();
  await expect(dialog.getByText(file)).toBeVisible();
  expect(readFileSync(file, 'utf8')).toBe('first external edit');
  const confirm = dialog.getByRole('checkbox', { name: 'Overwrite this changed file' });
  const submit = dialog.getByRole('button', { name: 'Overwrite and rewind' });
  await confirm.click();
  writeFileSync(file, 'second external edit');
  await submit.click();
  await expect(confirm).not.toBeChecked();
  await expect(submit).toBeDisabled();
  expect(readFileSync(file, 'utf8')).toBe('second external edit');
  await confirm.click();
  await submit.click();
  await expect(dialog).toBeHidden();
  expect(existsSync(file)).toBe(false);
  await expect(composer()).toHaveValue('write a draft');
  await expect(log.getByText('The draft is ready.')).toBeHidden();
  await log.getByRole('button', { name: /^Rewound/ }).click();
  await expect(log.getByText('The draft is ready.')).toBeVisible();
  await rpc(app, 'sessions.clear', { conversationId });
  await expect(log.getByText('The draft is ready.')).toBeHidden();
  await expect(composer()).toHaveValue('write a draft');
  await page.reload();
  await expect(composer()).toBeVisible({ timeout: 20_000 });
  await log.getByRole('button', { name: /^Previous session/ }).click();
  await expect(log.getByText('The draft is ready.')).toBeVisible();

  const follow = async (query: string) => {
    await page.evaluate((path) => {
      window.location.hash = path;
    }, `#/chat/${conversationId}?${query}`);
  };
  const back = page.getByRole('button', { name: 'Back to conversation' });
  await follow(`session=${first.asOf.sessionId}`);
  await expect(back).toBeVisible();
  await expect(composer()).toHaveCount(0);
  await expect(log.getByText('The draft is ready.')).toBeVisible();
  await expect(log.getByRole('button', { name: 'Retry' })).toHaveCount(0);
  await back.click();
  await expect(composer()).toBeVisible();
  await follow(`message=${messageId}`);
  await expect(back).toBeVisible();
  await expect(log.getByText('write a draft')).toBeInViewport();
  await expect(log.getByText('The draft is ready.')).toBeVisible();
  await back.click();
  await expect(composer()).toBeVisible();
  await expect(log.getByText('The draft is ready.')).toBeHidden();
  await page.getByRole('button', { name: 'Search in conversation' }).click();
  await page.getByPlaceholder(/Search this conversation|Find/i).fill('draft');
  await page.getByRole('button').filter({ hasText: 'The draft is ready.' }).click();
  await expect(log.getByText('The draft is ready.')).toBeInViewport();
  await expect(back).toBeVisible();
});

/** Query the disposable fixture even after Electron and its Core have exited. */
function recordedChoice(id?: string): { choice: string | null; answeredAt: number | null } {
  const db = new Database(join(dataDir, 'koda.db'), { readonly: true });
  try {
    const row = id
      ? db
          .prepare('select answer as choice, answered_at as answeredAt from approvals where id = ?')
          .get(id)
      : db.prepare('select state as choice, answered_at as answeredAt from agent_inputs').get();
    if (!row) throw new Error('the request is missing');
    return row as { choice: string | null; answeredAt: number | null };
  } finally {
    db.close();
  }
}

async function holdChoice(): Promise<{ id: string; started: number }> {
  await openChat();
  replies.push(
    toolCall('write_file', { path: 'choice.md', content: 'Saved' }),
    text(['Choice recorded.']),
  );
  await composer().fill('write the choice');
  await page.keyboard.press('Enter');
  const card = page.getByLabel(/Rhea needs a decision/);
  await expect(card).toBeVisible({ timeout: 30_000 });
  await card.getByRole('button', { name: 'Answer' }).click();
  await expect.poll(runningRuns).toBe(0);
  const pending = await rpc<{ items: { id: string }[] }>(app, 'approvals.list', {
    state: 'pending',
  });
  const id = pending.items[0]?.id;
  if (!id) throw new Error('missing approval');
  const allow = page.getByRole('button', { name: /Allow once/ }).first();
  await allow.click();
  const undo = page.getByRole('button', { name: 'Undo' }).first();
  await undo.click();
  expect(recordedChoice(id).choice).toBeNull();
  const started = Date.now();
  await allow.click();
  await expect(undo).toBeVisible();
  expect(recordedChoice(id).choice).toBeNull();
  return { id, started };
}

async function reloadPending() {
  // Electron handles beforeunload through will-prevent-unload. Playwright's
  // automatic dismiss would race Chromium after that dialog has gone.
  page.once('dialog', (dialog) => expect(dialog.type()).toBe('beforeunload'));
  const loaded = page.waitForEvent('domcontentloaded');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.reload());
  await loaded;
}

for (const trigger of ['pagehide', 'reload', 'close', 'quit'] as const) {
  test(`L06 §5.11.1: ${trigger} delivers a held answer to the Core before the undo timer`, async () => {
    const { id, started } = await holdChoice();
    if (trigger === 'pagehide') {
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    } else if (trigger === 'reload') {
      await reloadPending();
    } else if (trigger === 'close') {
      const closed = page.waitForEvent('close');
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
      await closed;
    } else {
      const closed = app.waitForEvent('close');
      await app.evaluate(({ app }) => {
        setImmediate(() => app.quit());
      });
      await closed;
    }
    await expect.poll(() => recordedChoice(id).choice, { timeout: 3_000 }).toBe('allow-once');
    expect(recordedChoice(id).answeredAt).toBeLessThan(started + 5_000);
    if (trigger === 'pagehide' || trigger === 'reload') {
      await expect(transcript().getByText('Choice recorded.')).toBeVisible({ timeout: 15_000 });
      await expect.poll(runningRuns).toBe(0);
    }
  });
}

for (const kind of ['ask_user', 'request_decision'] as const) {
  test(`L06 §5.11.1: reload preserves a held ${kind} answer`, async () => {
    await openChat();
    const form = kind === 'ask_user';
    const question = form
      ? { title: 'Pick a colour', fields: [{ id: 'colour', kind: 'text', label: 'Colour' }] }
      : {
          title: 'Pick a colour',
          options: [
            { id: 'red', label: 'Red' },
            { id: 'blue', label: 'Blue' },
          ],
        };
    replies.push(toolCall(kind, question), text(['Colour recorded.']));
    await composer().fill('ask for a colour');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Pick a colour').first()).toBeVisible({ timeout: 30_000 });
    const started = Date.now();
    if (form) {
      const input = page.getByRole('form', { name: 'Pick a colour' }).first();
      await input.getByLabel('Colour').fill('Blue');
      await input.getByRole('button', { name: 'Send' }).press('Enter');
    } else {
      await page.getByRole('button', { name: /Blue/ }).first().click();
    }
    await expect(page.getByRole('button', { name: form ? /Edit/ : /Undo/ }).first()).toBeVisible();
    expect(recordedChoice().choice).toBe('pending');
    await reloadPending();
    expect(recordedChoice().choice).toBe('answered');
    expect(recordedChoice().answeredAt).toBeLessThan(started + 5_000);
    await expect(transcript().getByText('Colour recorded.')).toBeVisible({ timeout: 15_000 });
    await expect.poll(runningRuns).toBe(0);
  });
}

test('an answer won by another client is never replaced and shows a warning', async () => {
  const { id } = await holdChoice();
  await rpc(app, 'approvals.answer', { approvalId: id, answer: 'deny' });
  await expect(
    page.getByText(/This request was closed before your answer went out/).first(),
  ).toBeVisible({
    timeout: 3_500,
  });
  await page.reload();
  expect(recordedChoice(id).choice).toBe('deny');
  await expect.poll(runningRuns).toBe(0);
});

async function sendRun(text: string) {
  const sent = await rpc<{ value: { runId: string } }>(app, 'sessions.send', {
    conversationId,
    text,
    uploadIds: [],
    delivery: 'queue',
  });
  return sent.value.runId;
}

test('L03 AC 14: a tainted session still asks before loading an allowed markdown image', async () => {
  await openChat();
  const { host, remote, width } = await prepareImage(page, dataDir);
  const cleanRequests = await observeImages(app);
  replies.push(text([`![A chart](${remote})`]));
  const id = await sendRun('show a chart');
  const run = () =>
    rpc<{ sessionId: string; sessionTaint: string; state: string }>(app, 'runs.get', {
      id,
    });
  const placeholder = () => transcript().getByText('Load image from ' + host);
  const image = () => transcript().getByRole('img', { name: 'A chart' });
  await expect(placeholder()).toBeVisible();
  await expect.poll(run).toMatchObject({ state: 'completed', sessionTaint: 'clean' });
  const { sessionId } = await run();
  expect(await cleanRequests()).toBe(0);
  await rpc(app, 'media.addHost', { host });
  await expect(image()).toHaveJSProperty('naturalWidth', width);
  await expect.poll(cleanRequests).toBe(1);

  // Hold the same message, cache and host grant constant. Only the saved session taint changes.
  await app.close();
  expect(closed).toBe(true);
  seedTaintedSession(dataDir, sessionId);
  await launchChat();
  const taintedRequests = await observeImages(app);
  await rpc(app, 'vault.unlock', { passphrase: PASS });
  await openChat();
  await expect.poll(run).toMatchObject({ sessionId, sessionTaint: 'tainted' });
  const grants = await rpc<{ items: { host: string }[] }>(app, 'media.listHosts');
  expect(grants.items).toContainEqual({ host, source: 'user', pathPrefix: null });
  await expect(placeholder()).toBeVisible();
  await expect(image()).toHaveCount(0);
  expect(await taintedRequests()).toBe(0);
  await transcript().getByRole('button', { name: 'Load once' }).click();
  await expect(image()).toHaveJSProperty('naturalWidth', width);
  await expect.poll(taintedRequests).toBe(1);
});

test('L01 §5.5: Cancel keeps the chat, Keep running closes all windows and the same run finishes', async () => {
  await openChat();
  let resume: () => void = () => undefined;
  const until = new Promise<void>((resolve) => {
    resume = resolve;
  });
  replies.push(text(['Working, ', 'finished.'], { chunks: 1, until }));
  const id = await sendRun('continue in the background');
  try {
    await expect(transcript().getByText('Working,')).toBeVisible();
    await expect.poll(runningRuns).toBe(1);
    await keepInBackground(app, page, id);
  } finally {
    resume();
  }
  await expect.poll(() => rpc(app, 'runs.get', { id })).toMatchObject({ state: 'completed' });
  await expect.poll(runningRuns).toBe(0);
});

test('L01 §5.5: closing the last window retains a run with a usage reset, then honors idle shutdown', async () => {
  await openChat();
  replies.push({
    status: 429,
    headers: { 'retry-after': '120' },
    json: { error: { type: 'rate_limit_error', message: 'Try again later.' } },
  });
  const id = await sendRun('hit a usage limit');
  await quitAfterResetHold(app, page, id);
});

test('L03 §5.8: deep links reach one live chat from CLI startup, a second process and open-url', async () => {
  await openChat();
  replies.push(
    text([
      'A saved reply.\n\n',
      `[Current conversation](koda://chat/${conversationId})\n\n`,
      '[https://shown.test](https://actual.test/path)',
    ]),
  );
  const id = await sendRun('make this conversation linkable');
  const links = await chatTargets(app, conversationId, id);
  await app.close();
  expect(closed).toBe(true);

  const profile = join(dataDir, 'handoff-profile');
  await launchChat(profile, ['koda:/' + links.message]);
  await rpc(app, 'vault.unlock', { passphrase: PASS });
  await verifyDeepLinks(app, page, dataDir, profile, links);
  await verifyRenderedLinks(app, page, links);
});
