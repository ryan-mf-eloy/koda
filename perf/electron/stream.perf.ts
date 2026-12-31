import { createHash } from 'node:crypto';
import { expect, type ElectronApplication } from '@playwright/test';
import { rpc } from '../../e2e/electron/launch';
import { createNativeChat } from '../../e2e/electron/native-chat';
import { pdf } from '../../test/fixtures/pdf';
import { percentile, record } from '../../test/fixtures/perf-record';
import { idOf } from '../seed/spec';
import { go } from './probe';
import { startStreamServer } from './stream-server';
import { test } from './window';

const SHOWN_MS = 30_000;
const LOADED_MS = 40_000;
const settle = (ms: number) => new Promise((done) => setTimeout(done, ms));

type Server = Awaited<ReturnType<typeof startStreamServer>>;

/** Three sessions of `W-stream`. They ask nobody, so no card stops them. */
async function sessions(app: ElectronApplication, server: Server) {
  const chat = await createNativeChat(
    app,
    { passphrase: 'a passphrase for a measurement' } as never,
    { url: server.url } as never,
  );
  const ids = [chat.conversationId];
  while (ids.length < 3) {
    const { value } = await rpc<{ value: { id: string } }>(app, 'conversations.create', {
      kind: 'session',
      agentIds: [chat.agentId],
    });
    ids.push(value.id);
  }
  return ids;
}

const send = (app: ElectronApplication, ids: readonly string[]) =>
  Promise.all(
    ids.map((conversationId) =>
      rpc(app, 'sessions.send', { conversationId, text: 'Write.', delivery: 'queue' }),
    ),
  );

/** A PDF of 20 MB: real pages with text, and one object that no page uses. */
async function addPdf(app: ElectronApplication): Promise<void> {
  const pages = pdf(400);
  const file = Buffer.concat([pages, Buffer.alloc(20_000_000 - pages.length, 32)]);
  const begun = await rpc<{ value: { uploadId: string; chunkBytes: number } }>(
    app,
    'uploads.begin',
    { name: 'report.pdf', size: file.length },
  );
  const { uploadId, chunkBytes } = begun.value;
  for (let offset = 0; offset < file.length; offset += chunkBytes)
    await rpc(app, 'uploads.append', {
      uploadId,
      offset,
      bytes: file.subarray(offset, offset + chunkBytes).toString('base64'),
    });
  const { value } = await rpc<{ value: Record<string, unknown> }>(app, 'uploads.commit', {
    uploadId,
    sha256: createHash('sha256').update(file).digest('hex'),
  });
  const ref = Object.fromEntries(
    ['uploadId', 'blobId', 'name', 'mime', 'sizeBytes', 'pageCount', 'flags']
      .map((key) => [key, key === 'uploadId' ? uploadId : value[key]])
      .filter(([, found]) => found !== undefined),
  );
  await rpc(app, 'knowledge.addFiles', { agentId: idOf('agt', 1), uploads: [ref] });
}

test('B6, B7, B14: three sessions stream while one is on the screen', async ({ desk }) => {
  const server = await startStreamServer();
  try {
    const { app, page } = await desk.launch(desk.place(), {
      KODA_TEST_PROVIDER_BASE: server.url,
    });
    const ids = await sessions(app, server);
    await go(page, `#/chat/${String(ids[0])}`);
    await expect(page.locator('main [role="log"]')).toBeVisible();
    await settle(3_000);

    server.talkFor(SHOWN_MS + 5_000);
    await send(app, ids);
    await expect.poll(() => server.streams()).toBeGreaterThanOrEqual(3);
    await settle(1_000);
    await page.evaluate(() => {
      dispatchEvent(new Event('koda-perf-tokens'));
      kodaProbe.longTasks.length = 0;
      kodaProbe.gaps.length = 0;
      kodaProbe.follow(true);
    });
    await settle(SHOWN_MS);
    const { longTasks, gaps, latencies } = await page.evaluate(() => {
      kodaProbe.follow(false);
      const { longTasks, gaps, latencies } = kodaProbe;
      return { longTasks, gaps, latencies };
    });
    const total = gaps.reduce((sum, gap) => sum + gap, 0);
    record('B6.long', longTasks.length, gaps.length, { longest: Math.max(0, ...longTasks) });
    record('B6.frame', percentile(gaps, 0.95), gaps.length, { p99: percentile(gaps, 0.99) });
    record('B6.fps', (gaps.length * 1_000) / total, gaps.length);
    record('B7.paint', percentile(latencies, 0.95), latencies.length, {
      median: percentile(latencies, 0.5),
    });

    await settle(6_000);
    server.talkFor(LOADED_MS);
    await send(app, ids);
    const from = Date.now();
    await addPdf(app);
    while (Date.now() - from < LOADED_MS - 5_000) {
      await rpc(app, 'reports.usage', { range: '90d' });
      await settle(1_000);
    }
    const { samples } = await rpc<{
      samples: { at: string; eventLoopP99Ms: number; eventLoopMaxMs: number }[];
    }>(app, 'diagnostics.perf');
    const loaded = samples.filter(({ at }) => Date.parse(at) > from);
    const p99 = loaded.map((sample) => sample.eventLoopP99Ms);
    record('B14.p99', Math.max(...p99), loaded.length, { median: percentile(p99, 0.5) });
    record('B14.max', Math.max(...loaded.map((sample) => sample.eventLoopMaxMs)), loaded.length);
  } finally {
    await server.close();
  }
});
