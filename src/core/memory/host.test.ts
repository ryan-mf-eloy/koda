import { createTables, table } from './vector-tables';
import { localProfile } from './spaces';
import { createKernelMeta } from '../db';
import { afterEach, expect, it, vi } from 'vitest';
import { migratedTestDb, seedToolRun } from '../db/testing';
import { proposalFixture, note, caller } from './testing';
import { hostMemory } from './host';
import { snapshot } from './snapshot';
import { agentWrites } from './writes';
import { clusters } from './clusters';

const end: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const f of end.splice(0).reverse()) await f();
});
function setup() {
  const t = migratedTestDb(),
    run = seedToolRun(t);
  const h = proposalFixture(t, run, end);
  const recorded = {
    mode: 'full-access' as const,
    taint: 'clean' as const,
    sources: [],
    instructionSource: 'owner' as const,
    chainDepth: 0,
    unattended: true,
  };
  const host = migratedTestDb();
  end.push(async () => host.close());
  const home = () => agentWrites(h.d);
  const link = hostMemory({
    db: host.db,
    meta: createKernelMeta(host),
    agentId: run.agentId,
    redactor: h.d.redactor,
    estimateTokens: h.d.estimateTokens,
  });
  const call = { ...h.context(), recorded };
  return { ...h, call, link, home, host };
}
it('L11 AC 23: a disconnected search without snapshot is retryable and the run continues', async () => {
  const h = setup();
  await expect(h.link.search({ query: 'pessoal' })).rejects.toMatchObject({
    code: 'host.home_unreachable',
    retryable: true,
  });
  expect(h.t.db.conn.prepare('SELECT status FROM runs').pluck().get()).toBe('running');
  expect((await h.remember()).status).toBe('saved');
});
it('L11 AC 24: mirror provenance and stricter taint apply to immediate home writes', async () => {
  const h = setup();
  const tainted = await h
    .home()
    .remember(note, { ...h.call, recorded: { ...h.call.recorded, taint: 'tainted' } });
  expect(await h.get(tainted.memory_id)).toMatchObject({
    status: 'pending',
    tainted: true,
    provenance: { sessionId: h.run.sessionId },
  });
  const clean = await h
    .home()
    .remember({ ...note, title: 'clean' }, { ...h.call, callId: h.t.ids.ulid() });
  expect(await h.get(clean.memory_id)).toMatchObject({ status: 'active', tainted: false });
  expect(await clusters(h.d, h.run.agentId, new AbortController().signal)).toEqual([]);
});
it('L11 AC 28: persists deferred writes on the host and delivers once across a lost acknowledgment', async () => {
  const h = setup();
  expect(h.link.defer('remember', note, h.call)).toMatchObject({
    memory_id: null,
    status: 'deferred',
  });
  expect(h.t.db.conn.prepare('SELECT count(*) FROM memories').pluck().get()).toBe(0);
  const restored = hostMemory({
    db: h.host.db,
    meta: createKernelMeta(h.host),
    agentId: h.run.agentId,
    redactor: h.d.redactor,
    estimateTokens: h.d.estimateTokens,
  });
  await expect(
    restored.replay({
      ...h.home(),
      remember: async (...args) => {
        await h.home().remember(...args);
        throw new Error('lost');
      },
    }),
  ).rejects.toThrow('lost');
  await restored.replay(h.home());
  await restored.replay(h.home());
  expect(
    h.t.db.conn
      .prepare('SELECT count(*) FROM memories WHERE session_id=?')
      .pluck()
      .get(h.run.sessionId),
  ).toBe(1);
  expect(h.appendBlock).toHaveBeenCalledTimes(1);
  await expect(h.home().remember({ ...note, title: 'stale' }, h.call)).rejects.toMatchObject({
    code: 'idempotency.conflict',
  });
});
it('L11 AC 29: the read-only host snapshot excludes workspace and unreviewed rows and forget revokes its revision', async () => {
  const h = setup();
  const changed = vi.fn();
  h.d.snapshotChanged = changed;
  const own = await h.remember();
  await h.library.create({ ...note, scope: 'workspace' }, caller);
  h.t.db.write((tx) => h.draft(tx, h.run.agentId, [{ ...note, title: 'private' }]));
  h.t.db.conn.exec("UPDATE memories SET status='active' WHERE source='import'");
  const copy = await snapshot(h.d, h.run.agentId);
  expect(copy.entries).toHaveLength(1);
  expect((await h.link.search({ query: 'pessoal' }, copy)).items[0]).toMatchObject({
    updatedAt: expect.any(String),
  });
  expect((await h.link.search({ query: 'pessoal' }, copy)).items[0]?.memory_id).toBe(own.memory_id);
  await h.library.delete({ ids: [own.memory_id] }, caller);
  expect(changed).toHaveBeenLastCalledWith(expect.anything(), h.run.agentId, true);
  expect((await snapshot(h.d, h.run.agentId)).entries).toEqual([]);
});
it('L11 AC 30: replay preserves recorded taint and source details on a clean mirror', async () => {
  const h = setup();
  h.link.defer('remember', note, {
    ...h.call,
    recorded: { ...h.call.recorded, taint: 'tainted', sources: ['web_fetch'] },
  });
  await h.link.replay(h.home());
  expect(h.last()).toMatchObject({
    kind: 'memory.write',
    details: {
      rows: expect.arrayContaining([{ labelKey: 'approval.memory.source', value: 'web_fetch' }]),
    },
  });
  expect(
    h.t.db.conn.prepare("SELECT count(*) FROM memories WHERE status='active'").pluck().get(),
  ).toBe(0);
});
it('L11 AC 29: snapshot vectors work offline only with the matching pinned revision', async () => {
  const h = setup();
  const own = await h.remember();
  const { conn } = h.t.db;
  const space = h.t.ids.next('ems');
  const vector = new Float32Array(localProfile.dimensions);
  vector[0] = 1;
  h.t.db.write(() => {
    createTables(conn, space, localProfile.dimensions);
    conn
      .prepare(
        "INSERT INTO embedding_spaces(id,kind,model,model_revision,dimensions,recall_floor,vector_only_floor,state,created_at) VALUES(?,'local','e5',?,384,0.35,0.50,'active',0)",
      )
      .run(space, localProfile.revision);
    conn
      .prepare(
        `INSERT INTO ${table('memory', space)}(rowid,agent_key,embedding) SELECT seq,agent_id,? FROM memories`,
      )
      .run(vector);
  });
  const copy = snapshot(h.d, h.run.agentId);
  const local = vi.fn(async () => vector);
  const link = hostMemory({
    db: h.host.db,
    meta: createKernelMeta(h.host),
    agentId: h.run.agentId,
    redactor: h.d.redactor,
    estimateTokens: h.d.estimateTokens,
    local,
  });
  expect((await link.recall('unrelated', copy))[0]?.memory_id).toBe(own.memory_id);
  expect(await link.recall('unrelated', { ...copy, revision: 'old' })).toEqual([]);
  expect(await h.link.recall('unrelated', copy)).toEqual([]);
  expect(local).toHaveBeenCalledTimes(1);
});
it('L11 AC 29: offline recall applies the same query and context budgets as home', async () => {
  const h = setup();
  await h.remember();
  await h.remember({ title: 'next' });
  const copy = snapshot(h.d, h.run.agentId);
  const deps = {
    db: h.host.db,
    meta: createKernelMeta(h.host),
    agentId: h.run.agentId,
    redactor: h.d.redactor,
    estimateTokens: (s: string) => (s.startsWith('- [') ? 600 : s.length),
  };
  const link = hostMemory(deps);
  expect(await link.recall('pessoal', copy)).toHaveLength(1);
  expect(await link.recall('a'.repeat(512) + ' pessoal', copy)).toEqual([]);
});

it('preserves the mandatory review across offline replay without inventing taint', async () => {
  const h = setup();
  h.link.defer('remember', note, { ...h.call, askReasons: ['rule_ask'] });
  await h.link.replay(h.home());
  await h.link.replay(h.home());
  expect(h.last()).toMatchObject({
    blocking: false,
    kind: 'memory.write',
    reasonCodes: ['rule_ask'],
  });
  expect(h.appendBlock).toHaveBeenCalledTimes(1);
  expect(h.t.db.conn.prepare('select status, tainted from memories').get()).toEqual({
    status: 'pending',
    tainted: 0,
  });
});
