import { it, expect } from 'vitest';
import { performance } from 'node:perf_hooks';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { KnowledgeIdSchema } from '@koda/contracts/entities/knowledge';
import { migratedTestDb, seedToolRun } from '../db/testing';
import { findSpace, table } from '../memory';
import { createKnowledge } from './index';
import { harness, caller } from './test-harness';
import { pdf } from './workload-data';

const full = process.env['KODA_KNOWLEDGE_BENCH'] === '1';
const files = full ? 5000 : 10,
  rows = full ? 100000 : 100;
function test() {
  const t = migratedTestDb(),
    run = seedToolRun(t),
    end: (() => Promise<void>)[] = [];
  const h = harness(t, run, end);
  let maxWriteMs = 0;
  const write = t.db.write.bind(t.db);
  if (full)
    t.db.write = (fn) => {
      const started = performance.now();
      try {
        return write(fn);
      } finally {
        maxWriteMs = Math.max(maxWriteMs, performance.now() - started);
      }
    };
  const k = createKnowledge(h.d);
  end.push(k.close);
  return {
    ...h,
    t,
    k,
    agentId: run.agentId,
    maxWriteMs: () => maxWriteMs,
    async close() {
      for (const done of end.reverse()) await done();
    },
  };
}
it('L13 §8: measure a 100-page text PDF with production workers and a deterministic provider', async ({
  onTestFinished,
}) => {
  const h = test();
  onTestFinished(h.close);
  await h.model();
  const pages = pdf(100);
  const upload = await h.upload('hundred.pdf', 'application/pdf', pages);
  const start = performance.now();
  const result = await h.k.service.addFiles({ agentId: h.agentId, uploads: [upload] }, caller);
  await h.drain();
  const elapsedMs = performance.now() - start;
  const id = KnowledgeIdSchema.parse(result.value.items[0]?.id);
  expect((await h.k.service.get({ id }, caller)).status).toBe('indexed');
  expect(h.d.embeddings.vectorBytes(h.agentId).knowledge).toBeGreaterThan(0);
  if (full)
    console.warn({ pages: 100, elapsedMs, pdfBytes: pages.length, maxWriteMs: h.maxWriteMs() });
});
it(
  'L13 §8: measure hybrid search on partitioned SQLite vectors and FTS',
  { timeout: 120000 },
  async ({ onTestFinished }) => {
    const h = test();
    onTestFinished(h.close);
    await h.model();
    const { conn } = h.t.db,
      item = h.t.ids.next('kno'),
      agent = h.agentId;
    const space = findSpace(conn, 'active')!;
    const vector = new Float32Array(space.dimensions).fill(1);
    conn
      .prepare(
        "INSERT INTO knowledge_items(id,agent_id,name,kind,origin,location,status,added_at,updated_at) VALUES(?,?,'test','file','upload','x','indexed',0,0)",
      )
      .run(item, agent);
    const doc = conn.prepare(
      "INSERT INTO knowledge_docs(item_id,external_id,title,mime,size_bytes,content_hash,markdown_hash,status) VALUES(?,?,?,'text/plain',100,'a','a','indexed')",
    );
    const chunk = conn.prepare(
      'INSERT INTO knowledge_chunks(doc_id,item_id,agent_id,ord,heading_path,text,tokens,chunk_hash) VALUES(?,?,?,?,?,?,6,?)',
    );
    const vec = conn.prepare(
      'INSERT INTO ' +
        table('knowledge', space.id) +
        '(rowid,agent_id,embedding) VALUES(CAST(? AS INTEGER),?,?)',
    );
    for (let start = 0; start < rows; start += 100)
      h.t.db.write(() => {
        const docId = doc.run(item, String(start), 'Topic ' + start).lastInsertRowid;
        for (let n = 0; n < 100; n++) {
          const id = chunk.run(
            docId,
            item,
            agent,
            n,
            'Heading ' + start,
            'postal zone' + n + ' section ' + start,
            String(start + n),
          ).lastInsertRowid;
          vec.run(id, agent, vector);
        }
      });
    const samples: number[] = [];
    for (let n = 0; n < (full ? 32 : 2); n++) {
      h.k.finishRun(h.run.runId);
      const start = performance.now();
      const result = await h.k.search({ ...h.query, query: 'zone' + n });
      samples.push(performance.now() - start);
      expect(result.snippets.length).toBeGreaterThan(0);
    }
    samples.sort((a, b) => a - b);
    if (full)
      console.warn({
        rows,
        dimensions: space.dimensions,
        p95Ms: samples[Math.ceil(samples.length * 0.95) - 1],
      });
  },
);
it(
  'L13 §8: measure a complete unchanged folder sync without conversion',
  { timeout: 120000 },
  async ({ onTestFinished }) => {
    const h = test();
    onTestFinished(h.close);
    const path = join(h.t.dir, 'folder');
    await mkdir(path);
    for (let n = 0; n < files; n++)
      await writeFile(join(path, 'note' + n + '.md'), 'postal zone ' + n);
    h.paths.redeem.mockReturnValue({ kind: 'directory', path });
    const id = KnowledgeIdSchema.parse(
      (await h.k.service.addFolder({ agentId: h.agentId, grant: 'grant' }, caller)).value.id,
    );
    await h.drain();
    const start = performance.now();
    await h.k.service.syncNow({ id }, caller);
    await h.drain();
    const syncMs = performance.now() - start;
    expect(
      h.t.db.conn.prepare('SELECT doc_count FROM knowledge_items WHERE id=?').pluck().get(id),
    ).toBe(files);
    if (full) console.warn({ files, syncMs, maxWriteMs: h.maxWriteMs() });
  },
);
