import { it, afterEach, expect, vi } from 'vitest';
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { migratedTestDb, seedToolRun } from '../db/testing';
import { KodaError } from '../kernel';
import { KnowledgeIdSchema } from '@koda/contracts/entities/knowledge';
import { knowledgeContract } from '@koda/contracts/rpc/knowledge';
import { createKnowledge } from './index';
import { harness, caller } from './test-harness';
const end: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const f of end.splice(0).reverse()) await f();
});
function setup() {
  const t = migratedTestDb(),
    run = seedToolRun(t),
    h = harness(t, run, end);
  const k = createKnowledge(h.d);
  end.push(k.close);
  const s = k.service;
  const agentId = run.agentId;
  const get = (id: string) => s.get({ id: KnowledgeIdSchema.parse(id) }, caller);
  const url = 'https://example.test/page';
  const link = async () =>
    KnowledgeIdSchema.parse((await s.addLink({ agentId, url }, caller)).value.id);
  const add = async (text = 'postal vocabulary') =>
    KnowledgeIdSchema.parse(
      (
        await s.addFiles(
          { agentId, uploads: [await h.upload('notes.txt', 'text/plain', text)] },
          caller,
        )
      ).value.items[0]?.id,
    );
  return { ...h, t, k, s, agentId, get, linkId: link, add, conn: t.db.conn };
}
it('L13 AC 4, L13 AC 26, L09 AC 74: unchanged folder bytes skip conversion and embedding but refresh taint marks by path and hash', async () => {
  const h = setup();
  await h.model();
  const root = join(h.t.dir, 'picked');
  await mkdir(root);
  const path = join(root, 'notes.md');
  await writeFile(path, 'postal vocabulary');
  await writeFile(join(root, 'other.md'), 'another file');
  h.paths.redeem.mockReturnValue({ kind: 'directory', path: root });
  const id = KnowledgeIdSchema.parse(
    (await h.s.addFolder({ agentId: h.agentId, grant: 'grant' }, caller)).value.id,
  );
  await h.drain();
  const convert = vi.spyOn(h.d.media, 'probe');
  h.embed.mockClear();
  h.d.taint.fileMarked = (file, host, sha) => file === path && host === null && sha.length === 64;
  await h.s.syncNow({ id }, caller);
  await h.drain();
  expect(convert).not.toHaveBeenCalled();
  expect(h.embed).not.toHaveBeenCalled();
  expect(await h.get(id)).toMatchObject({ taintedFiles: 1, status: 'indexed' });
  await h.k.retrieve(h.query);
  expect(h.taint.raise).toHaveBeenCalledWith(
    expect.anything(),
    'tainted',
    'knowledge',
    expect.anything(),
  );
  h.d.taint.fileMarked = () => false;
  await h.s.syncNow({ id }, caller);
  await h.drain();
  expect(h.embed).toHaveBeenCalledTimes(1);
  expect((await h.get(id)).taintedFiles).toBe(0);
  await h.k.retrieve(h.query);
  expect(h.taint.raise).toHaveBeenLastCalledWith(
    expect.anything(),
    'exposed',
    'knowledge',
    expect.anything(),
  );
});
it('L13 AC 5: incremental sync reuses equal chunks and embeddings in a fifty-section document', async () => {
  const h = setup();
  await h.model();
  const parts = Array.from({ length: 50 }, (_, i) => '# Topic ' + i + '\npostal ' + i);
  h.link.mockImplementation(async ({ url }) => ({
    url,
    status: 200,
    mime: 'text/markdown',
    bytes: Buffer.from(parts.join('\n')),
  }));
  const id = await h.linkId();
  await h.drain();
  expect(h.embed.mock.calls.flatMap(([x]) => x.texts)).toHaveLength(50);
  const ids = () => h.conn.prepare('SELECT id FROM knowledge_chunks ORDER BY id').pluck().all();
  const before = ids();
  h.embed.mockClear();
  parts[2] += ' revised';
  await h.s.syncNow({ id }, caller);
  await h.drain();
  expect(h.embed.mock.calls.flatMap(([x]) => x.texts)).toHaveLength(1);
  expect(ids().filter((x) => before.includes(x))).toHaveLength(49);
});
it('L13 AC 6, L13 AC 12: duplicate from cache, then remove FTS, vectors, docs and blob refs transactionally', async () => {
  const h = setup();
  await h.model();
  const id = await h.add();
  await h.drain();
  const blob = String(h.conn.prepare('SELECT blob_id FROM knowledge_items').pluck().get());
  expect(h.d.embeddings.vectorBytes(h.agentId).knowledge).toBe(512);
  const other = seedToolRun(h.t).agentId;
  h.embed.mockClear();
  h.t.db.write((tx) => h.k.copyItems(tx, h.agentId, other));
  await h.drain();
  expect(h.embed).not.toHaveBeenCalled();
  expect(h.d.embeddings.vectorBytes(other).knowledge).toBe(512);
  await h.s.remove({ ids: [id] }, caller);
  await h.drain();
  expect(h.d.embeddings.vectorBytes(h.agentId).knowledge).toBe(0);
  expect(h.app.blobs.info(blob)?.refs).toBe(1);
  h.t.db.write((tx) => h.k.deleteForAgent(tx, other));
  for (const table of ['knowledge_items', 'knowledge_chunks', 'knowledge_docs'])
    expect(
      h.conn
        .prepare('SELECT count(*) FROM ' + table)
        .pluck()
        .get(),
    ).toBe(0);
  expect(
    h.conn
      .prepare(
        "SELECT count(*) FROM knowledge_chunks_fts WHERE knowledge_chunks_fts MATCH 'postal'",
      )
      .pluck()
      .get(),
  ).toBe(0);
  expect(h.app.blobs.info(blob)?.refs).toBe(0);
});
it('L13 AC 7, L13 AC 8: 304 retains indexed rows, daily jitter never runs early, missed work waits two minutes at boot', async () => {
  const h = setup();
  h.link.mockImplementationOnce(async ({ url }) => ({
    url,
    status: 200,
    mime: 'text/plain',
    bytes: Buffer.from('postal vocabulary'),
    etag: 'test',
  }));
  h.link.mockResolvedValue({ status: 304 });
  const id = await h.linkId();
  await h.drain();
  const before = await h.get(id);
  h.t.clock.advance(26 * 3600000);
  h.k.start();
  h.t.clock.advance(119999);
  await h.drain();
  expect(h.link).toHaveBeenCalledTimes(1);
  h.t.clock.advance(1);
  await h.drain();
  expect(h.link).toHaveBeenLastCalledWith(expect.objectContaining({ etag: 'test' }));
  const after = await h.get(id);
  expect(after.docs).toEqual(before.docs);
  expect(after.lastSyncedAt).not.toBe(before.lastSyncedAt);
  h.t.clock.advance(23 * 3600000);
  await h.drain();
  expect(h.link).toHaveBeenCalledTimes(2);
});
it('L13 AC 13, L13 AC 21: the guarded link denial fails without indexing and emits sync transitions', async () => {
  const h = setup();
  const events = vi.fn();
  h.d.domainBus.on('sync_job.changed', events);
  h.link.mockRejectedValue(new KodaError('knowledge.invalid_url'));
  const id = await h.linkId();
  await h.drain();
  expect((await h.get(id)).status).toBe('failed');
  expect(
    h.conn
      .prepare('SELECT state FROM sync_jobs WHERE id=?')
      .pluck()
      .get('knowledge:' + id),
  ).toBe('failing');
  expect(events.mock.calls.length).toBeGreaterThanOrEqual(3);
  expect(h.conn.prepare('SELECT count(*) FROM knowledge_chunks').pluck().get()).toBe(0);
});
it('L13 AC 15: recovers a lease after restart and retries a worker crash without duplicating rows', async () => {
  const h = setup();
  const id = await h.add();
  expect(h.d.jobs.leaseNext()?.kind).toBe('knowledge.ingest');
  expect(h.d.jobs.recoverLeased()).toBe(1);
  vi.spyOn(h.d.worker!, 'chunk').mockRejectedValueOnce(new KodaError('knowledge.index_failed'));
  await h.drain();
  h.t.clock.advance(20000);
  await h.drain();
  expect((await h.get(id)).status).toBe('indexed');
  expect(h.conn.prepare('SELECT count(*) FROM knowledge_chunks').pluck().get()).toBe(1);
});
it('L13 AC 19, L13 AC 30: local grants are bound to the picker and repo arguments cannot change protocols or inject options', async () => {
  const h = setup();
  const agentId = h.agentId;
  for (const url of ['file:///path', 'ssh://example.test/r', 'ext::sh -c test'])
    await expect(h.s.addRepo({ agentId, source: { url } }, caller)).rejects.toMatchObject({
      code: 'knowledge.repo_scheme',
    });
  await expect(
    h.s.addRepo(
      { agentId, source: { url: 'https://example.test/r' }, ref: '--upload-pack=x' },
      caller,
    ),
  ).rejects.toMatchObject({ code: 'git.invalid_ref' });
  expect(
    knowledgeContract.addFolder['~orpc'].inputSchema?.safeParse({ agentId, path: h.t.dir }).success,
  ).toBe(false);
  h.paths.redeem.mockImplementation(() => {
    throw new KodaError('path.grant_invalid');
  });
  await expect(h.s.addFolder({ agentId, grant: 'foreign' }, caller)).rejects.toMatchObject({
    code: 'path.grant_invalid',
  });
  expect(h.paths.redeem).toHaveBeenCalledWith('foreign', caller.clientId);
});
it('L13 AC 23, L13 AC 31: imported files taint until locally vouched for', async () => {
  const h = setup();
  const ref = await h.upload('n.md', 'text/markdown', 'postal');
  const id = h.t.db.write((tx) => h.k.importFile(tx, h.agentId, ref.blobId, ref.name));
  await h.drain();
  await h.k.retrieve(h.query);
  expect(h.taint.raise).toHaveBeenLastCalledWith(
    expect.anything(),
    'tainted',
    'knowledge',
    expect.anything(),
  );
  await expect(
    h.s.setUntrusted({ id, untrusted: false }, { ...caller, principal: 'device:test' }),
  ).rejects.toMatchObject({ code: 'rpc.forbidden' });
  await h.s.setUntrusted({ id, untrusted: false }, caller);
  await h.k.retrieve(h.query);
  expect(h.taint.raise).toHaveBeenLastCalledWith(
    expect.anything(),
    'exposed',
    'knowledge',
    expect.anything(),
  );
});
it('L13 AC 28: duplicate uploads do not suppress the rest of the batch', async () => {
  const h = setup(),
    existingId = await h.add('postal');
  const dup = await h.upload('another.txt', 'text/plain', 'postal');
  const unique = await h.upload('other.txt', 'text/plain', 'invoice');
  const result = await h.s.addFiles({ agentId: h.agentId, uploads: [dup, unique] }, caller);
  expect(result.value).toMatchObject({
    items: [{ name: 'other.txt' }],
    skipped: [{ existingId, code: 'knowledge.duplicate' }],
  });
});
