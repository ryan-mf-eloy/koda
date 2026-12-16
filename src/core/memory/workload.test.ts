import { it, expect, afterEach } from 'vitest';
import { migratedTestDb, seedToolRun } from '../db/testing';
import { caller, note, memoryFixture } from './memory-fixture';
import { createMemory } from './memory';
import { rank } from './ranking';
import { table, createTables } from './vector-tables';
import { localProfile } from './spaces';
import { hash } from './rows';

const clean: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const f of clean.splice(0).reverse()) await f();
});

async function timed(n: number, operation: () => Promise<unknown> | unknown) {
  const samples: number[] = [];
  for (let i = 0; i <= n; i++) {
    const start = performance.now();
    await operation();
    samples.push(performance.now() - start);
  }
  const first = samples.shift();
  samples.sort((a, b) => a - b);
  return { n, first, p95: samples[Math.ceil(0.95 * n) - 1] };
}

// The model-free workload distinguishes SQLite/search cost from model latency.
it('L11 §8: warm list, remember, lexical and fused recall with 2500 vectors at 384 dimensions', async ({
  annotate,
}) => {
  const t = migratedTestDb(),
    run = seedToolRun(t);
  const { d } = memoryFixture(t, run, clean);
  const m = createMemory(d);
  clean.push(m.close);
  const id = t.ids.next('ems');
  const { conn } = t.db;
  const { agentId } = run;
  const embedding = new Float32Array(localProfile.dimensions);
  embedding[0] = 1;
  const page = { agentId, scope: 'both' as const, status: 'active' as const, limit: 50 };
  const fill =
    conn.prepare(`INSERT INTO memories(id,agent_id,scope,kind,title,content,source,status,content_hash,created_at,updated_at)
 VALUES(?,?,?, 'fact',?,?,'user','active',?,0,0)`);
  t.db.write(() => {
    createTables(conn, id, localProfile.dimensions);
    for (let i = 20; i < 2500; i++) {
      const title = 'entry ' + i;
      const content = 'recipient ' + (i % 100);
      const owner = i < 2000 ? agentId : null;
      fill.run(
        t.ids.next('mem'),
        owner,
        owner ? 'agent' : 'workspace',
        title,
        content,
        hash({ title, content, kind: 'fact' }),
      );
    }
  });
  const remember = await timed(19, () =>
    m.remember(
      { ...note, title: t.ids.ulid() },
      { runId: run.runId, callId: t.ids.ulid(), messageId: t.ids.next('msg') },
    ),
  );
  t.db.write(() => {
    const add = conn.prepare(
      `INSERT INTO ${table('memory', id)}(rowid,agent_key,embedding) VALUES(CAST(? AS INTEGER),?,?)`,
    );
    for (let i = 1; i <= 2500; i++) {
      const v = new Float32Array(localProfile.dimensions);
      v[0] = 1;
      v[1 + (i % 383)] = (i % 199) / 100;
      add.run(i, i > 1980 && i <= 2480 ? 'ws' : agentId, v);
    }
  });
  expect((await m.service.list(page, caller)).items).toHaveLength(50);
  const context = () => m.context({ runId: run.runId, query: 'recipient' });
  expect((await context()).recall).toHaveLength(5);
  const list = await timed(50, () => m.service.list(page, caller));
  const fts = await timed(50, context);
  const vector = { id, embedding, floor: 0.35, isolated: 0.5 };
  const request = {
    agentId,
    includeWorkspace: true,
    corpus: 'memory' as const,
    mode: 'auto' as const,
    query: '',
    limit: 5,
    vector,
  };
  const knn = await timed(50, () => rank(conn, request));
  d.embeddings.retrieve = async (input) => rank(conn, { ...request, query: input.query });
  expect((await context()).recall).toHaveLength(5);
  const fused = await timed(50, context);
  await annotate(JSON.stringify({ unit: 'ms', remember, list, fts, knn, fused }));
});
