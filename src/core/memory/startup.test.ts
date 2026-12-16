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

it('L11 §6: text-only maintenance retries a failed transaction without marking it complete', async ({
  onTestFinished,
}) => {
  const t = migratedTestDb();
  const end: (() => Promise<void>)[] = [];
  onTestFinished(async () => {
    for (const finish of end) await finish();
  });
  const h = embeddingFixture(t, seedToolRun(t).agentId, end, false);
  const seq = h.memory();
  const chunk = h.chunk();
  const query = { ...h.input, corpus: 'knowledge' as const, itemIds: [chunk.item] };
  const marker = 'embedding.maintenanceAt';
  await h.e.start();
  t.clock.advance(0);
  const last = h.deps.meta.get(marker);
  h.conn
    .prepare(
      "INSERT INTO memories_fts(memories_fts,rowid,title,content) SELECT 'delete',seq,title,content FROM memories WHERE seq=?",
    )
    .run(seq);
  h.conn
    .prepare(
      "INSERT INTO knowledge_chunks_fts(knowledge_chunks_fts,rowid,heading_path,text) SELECT 'delete',id,heading_path,text FROM knowledge_chunks WHERE id=?",
    )
    .run(chunk.seq);
  const day = 86_400_000;
  t.clock.advance(5 * day);
  await h.restart();
  t.clock.advance(2 * day - 1);
  expect(await h.e.retrieve(h.input)).toEqual([]);
  expect(await h.e.retrieve(query)).toEqual([]);
  h.conn.exec(`CREATE TEMP TRIGGER fail_maintenance BEFORE INSERT ON kernel_meta
    WHEN new.key = '${marker}' BEGIN SELECT RAISE(ABORT,'unavailable'); END`);
  t.clock.advance(1);
  expect(h.deps.meta.get(marker)).toBe(last);
  expect(await h.e.retrieve(h.input)).toEqual([]);
  expect(await h.e.retrieve(query)).toEqual([]);
  h.conn.exec('DROP TRIGGER fail_maintenance');
  t.clock.advance(10 * 60_000);
  expect(await h.e.retrieve(h.input)).toMatchObject([{ seq, vectorRank: null }]);
  expect(await h.e.retrieve(query)).toMatchObject([{ seq: chunk.seq, vectorRank: null }]);
  expect(h.deps.meta.get(marker)).toBe(t.clock.now());
  t.db.write((tx) => h.deps.meta.set(tx, marker, t.clock.now() + day));
  await h.restart();
  t.clock.advance(0);
  expect(h.deps.meta.get(marker)).toBe(t.clock.now());
  expect(h.embed).not.toHaveBeenCalled();
});
