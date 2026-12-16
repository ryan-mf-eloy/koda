import { it, expect, vi } from 'vitest';
import { migratedTestDb, seedToolRun } from '../db/testing';
import { caller, embeddingFixture } from './testing';
import { consent } from './spaces';
import * as assets from './assets';

it('does not reacquire missing local assets during startup, even with stored consent', async ({
  onTestFinished,
}) => {
  const t = migratedTestDb();
  const end: (() => Promise<void>)[] = [];
  onTestFinished(async () => {
    for (const finish of end) await finish();
  });
  const h = embeddingFixture(t, seedToolRun(t).agentId, end, true);
  h.deps.settings.set(consent, true, 'local-desktop');
  t.db.write((tx) => h.deps.meta.set(tx, 'ocr.downloadAccepted', true));
  await h.restart();
  await vi.waitFor(async () =>
    expect(await h.status()).toMatchObject({
      mode: 'text-only',
      assets: { e5: { downloading: false }, ocr: { downloading: false } },
    }),
  );
  expect(h.download).not.toHaveBeenCalled();
});

it('never uses a replacement local extractor to search a previous revision', async ({
  onTestFinished,
}) => {
  const t = migratedTestDb();
  const end: (() => Promise<void>)[] = [];
  onTestFinished(async () => {
    for (const finish of end) await finish();
    vi.restoreAllMocks();
  });
  const h = embeddingFixture(t, seedToolRun(t).agentId, end, true);
  vi.spyOn(assets, 'cached').mockResolvedValue(true);
  vi.spyOn(assets, 'installAssets').mockResolvedValue(undefined);
  const local = vi.fn(async (texts: string[]) => texts.map(() => new Float32Array(384).fill(1)));
  h.deps.local.embed = local;
  h.memory();
  await h.e.start();
  await h.e.service.acceptModelDownload({}, caller);
  await h.e.idle();
  expect((await h.status()).mode).toBe('hybrid');
  t.db.write((tx) => tx.conn.prepare("UPDATE embedding_spaces SET model_revision='old'").run());
  local.mockClear();
  await h.e.retrieve(h.input);
  expect(local).not.toHaveBeenCalled();
});
