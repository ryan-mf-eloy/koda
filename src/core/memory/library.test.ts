import { MemoryIdSchema } from '@koda/contracts/entities/memory';
import { afterEach, expect, it } from 'vitest';
import { migratedTestDb, seedToolRun } from '../db/testing';
import { memoryFixture, caller, note } from './testing';
import { createLibrary } from './library';

const clean: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const f of clean.splice(0)) await f();
});
function setup() {
  const t = migratedTestDb(),
    run = seedToolRun(t);
  const f = memoryFixture(t, run, clean);
  const service = createLibrary(f.d);
  const create = (title: string, agentId = run.agentId) =>
    service.create({ ...note, title, scope: 'agent', agentId }, caller);
  return { ...f, t, run, service, create };
}

it('L11 AC 5: canonical Unicode, whitespace and case duplicates include the existing id', async () => {
  const { service, create, run } = setup();
  const a = await create('  Café    de MARÇO ');
  expect(() => create('Cafe\u0301 de março')).toThrow(
    expect.objectContaining({
      code: 'memory.duplicate',
      messageRef: expect.objectContaining({ params: { id: a.value.id } }),
    }),
  );
  expect(() => service.create({ ...note, scope: 'workspace', kind: 'project' }, caller)).toThrow(
    'memory.invalid',
  );
  const b = await create('second');
  await service.update({ id: MemoryIdSchema.parse(a.value.id), patch: { pinned: true } }, caller);
  const page = {
    agentId: run.agentId,
    scope: 'both' as const,
    status: 'active' as const,
    limit: 1,
  };
  const first = await service.list(page, caller);
  expect(first.items[0]?.id).toBe(a.value.id);
  expect((await service.list({ ...page, cursor: first.nextCursor! }, caller)).items[0]?.id).toBe(
    b.value.id,
  );
  expect((await service.list({ ...page, query: 'marco' }, caller)).items[0]?.id).toBe(a.value.id);
  expect(await service.counts({ agentId: run.agentId }, caller)).toMatchObject({
    all: 2,
    pinned: 1,
  });
});

it('L11 AC 12: a hard delete removes every revision, FTS hit, vector and stored byte', async () => {
  const h = setup();
  const { service, t, run } = h;
  await h.d.embeddings.start();
  await h.d.embeddings.service.setEmbeddingModel(
    { kind: 'provider', providerId: t.ids.next('prv'), model: 'fake' },
    caller,
  );
  const {
    value: { id: rawId },
  } = await h.create('memory');
  const id = MemoryIdSchema.parse(rawId);
  for (let n = 0; n < 21; n++)
    await service.update({ id, patch: { title: 'updated ' + n } }, caller);
  await h.d.embeddings.idle();
  expect((await service.get({ id }, caller)).revisions).toHaveLength(20);
  expect(h.d.embeddings.vectorBytes(run.agentId).memory).toBe(512);
  await service.delete({ ids: [id] }, caller);
  for (const table of ['memories', 'memory_revisions'])
    expect(
      t.db.conn
        .prepare('select count(*) from ' + table)
        .pluck()
        .get(),
    ).toBe(0);
  expect(
    t.db.conn.prepare("select rowid from memories_fts where memories_fts match 'updated'").all(),
  ).toEqual([]);
  expect(h.d.embeddings.vectorBytes(run.agentId).memory).toBe(0);
  expect(() => service.get({ id }, caller)).toThrow('memory.not_found');
  expect(h.balance()).toBe(0);
});

it('L11 AC 13: clear requires the current agent name and keeps other agents and workspace records', async () => {
  const { create, service, t, run } = setup();
  const other = seedToolRun(t);
  await create('own');
  await create('other', other.agentId);
  await service.create({ ...note, scope: 'workspace' }, caller);
  expect(() => service.clear({ agentId: run.agentId, confirmName: 'Old name' }, caller)).toThrow(
    'agent.confirm_mismatch',
  );
  expect(
    (await service.clear({ agentId: run.agentId, confirmName: 'Ada' }, caller)).value.deleted,
  ).toBe(1);
  expect(
    (
      await service.list(
        { scope: 'both', agentId: other.agentId, status: 'active', limit: 50 },
        caller,
      )
    ).items,
  ).toHaveLength(2);
});

it('L11 AC 31: imported pin requests need explicit review from this computer', async () => {
  const h = setup();
  const { run, t, service } = h;
  const result = t.db.write((tx) => h.draft(tx, run.agentId, [{ ...note, pinned: true }]));
  const id = result.ids[0]!;
  expect(await service.get({ id }, caller)).toMatchObject({
    source: 'import',
    tainted: true,
    status: 'pending',
    pinned: false,
    provenance: {},
  });
  expect(await h.d.embeddings.retrieve(h.query)).toEqual([]);
  await service.update({ id, patch: { title: 'Imported personal note' } }, caller);
  expect(await service.get({ id }, caller)).toMatchObject({
    source: 'import',
    tainted: true,
    status: 'pending',
    reviewedAt: null,
  });
  const accept = { ids: [id], action: 'accept' as const };
  expect(() => service.reviewImported(accept, { ...caller, principal: 'device:away' })).toThrow(
    'rpc.forbidden',
  );
  await service.reviewImported(accept, caller);
  expect((await service.get({ id }, caller)).reviewedAt).not.toBeNull();
  expect(await h.d.embeddings.retrieve(h.query)).toHaveLength(1);
});

it('invalidates the scoped memory subscription for every write and clear', async () => {
  const h = setup();
  const seq = h.t.feed.head();
  await h.create('own');
  await h.service.create({ ...note, scope: 'workspace' }, caller);
  await h.service.clear({ agentId: h.run.agentId, confirmName: 'Ada' }, caller);
  const result = h.t.feed.read(seq);
  if (result.type !== 'items') throw new Error('expected scoped changes');
  expect(result.items.map((i) => [i.topic, i.entityId, i.op])).toEqual([
    ['memory', 'agent:' + h.run.agentId, 'invalidate'],
    ['memory', 'workspace', 'invalidate'],
    ['memory', 'agent:' + h.run.agentId, 'invalidate'],
  ]);
});
it('L11 §5.7: unused entries older than 180 days are marked stale, never automatically removed', async () => {
  const h = setup();
  const id = MemoryIdSchema.parse((await h.create('retained')).value.id);
  h.t.clock.advance(181 * 86400000);
  expect(await h.service.get({ id }, caller)).toMatchObject({ stale: true });
  expect(
    (
      await h.service.list(
        { scope: 'agent', agentId: h.run.agentId, status: 'active', limit: 50 },
        caller,
      )
    ).items[0],
  ).toMatchObject({ id, stale: true });
  h.t.db.conn.exec('UPDATE memories SET use_count=1');
  expect(await h.service.get({ id }, caller)).toMatchObject({ stale: false });
});
