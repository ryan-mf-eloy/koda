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

it('blocks all vector use of a locked provider without selecting a local fallback', async ({
  onTestFinished,
}) => {
  const t = migratedTestDb();
  const end: (() => Promise<void>)[] = [];
  onTestFinished(async () => {
    for (const finish of end) await finish();
    vi.restoreAllMocks();
  });
  const h = embeddingFixture(t, seedToolRun(t).agentId, end, true);
  const listeners = new Set<() => void>();
  let held = false;
  h.deps.providerLock = {
    held: () => held,
    onUnlocked(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  await h.e.start();
  await h.set();
  await h.e.idle();
  const space = (await h.status()).active!.id;
  vi.spyOn(assets, 'cached').mockResolvedValue(true);
  h.deps.settings.set(consent, true, 'local-desktop');
  held = true;
  h.memory();
  h.profile.mockClear();
  await h.restart();
  expect(listeners.size).toBe(1);
  expect(await h.status()).toMatchObject({ mode: 'text-only', building: null });
  await h.e.retrieve(h.input);
  const chunk = { tokens: 2, hash: 'chunk', headingPath: 'route', text: 'north' };
  await expect(
    h.e.prepareChunks([chunk], { revision: 'test', approved: () => false }),
  ).rejects.toMatchObject({ code: 'vault.locked' });
  expect(h.profile).not.toHaveBeenCalled();
  expect(h.permit).not.toHaveBeenCalled();
  expect(h.embed).not.toHaveBeenCalled();
  expect(h.deps.local.embed).not.toHaveBeenCalled();
  expect(h.download).not.toHaveBeenCalled();
  held = false;
  for (const unlock of listeners) unlock();
  await h.e.idle();
  expect((await h.status()).active?.id).toBe(space);
  expect(h.embed).toHaveBeenCalledTimes(1);
  held = true;
  await h.e.retrieve(h.input);
  expect(h.embed).toHaveBeenCalledTimes(1);
  held = false;
  h.permit.mockResolvedValueOnce(false);
  await h.set('replacement');
  await h.e.idle();
  const build = (await h.status()).building!;
  expect(build.paused?.reason).toBe('budget');
  held = true;
  expect(() =>
    h.e.service.resumeEmbedding(
      { confirmEstimate: true, expectedSpaceId: build.id as `ems_${string}` },
      caller,
    ),
  ).toThrow(expect.objectContaining({ code: 'vault.locked' }));
  expect((await h.status()).building).toEqual(build);
  await h.e.close();
  expect(listeners.size).toBe(0);
});
