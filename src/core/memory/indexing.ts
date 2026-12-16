import type { WriteTx } from '../db';
import { publishEvent } from '../db';
import type { EmbeddingDeps } from './runtime-ports';
import type { Corpus } from './embedding-ports';
import { partition, table, type Connection } from './vector-tables';
import {
  batchSize,
  cachedChunk,
  chunkKey,
  passage,
  permit,
  saveChunk,
  type ChunkInput,
} from './chunk-cache';
import { findSpace, notify, pause, retire, type Space } from './spaces';
import { embed } from './inference';

interface Row extends ChunkInput {
  seq: number;
  owner: string;
  corpus: Corpus;
  updated: number;
}
const memories = `SELECT 'memory' corpus, seq,coalesce(agent_id,'ws') owner,title headingPath,content text,
 content_hash hash,updated_at updated,0 tokens FROM memories WHERE status='active'`;
const knowledge = `SELECT 'knowledge' corpus,c.id seq,c.agent_id owner,c.heading_path headingPath,c.text,
 c.chunk_hash hash,i.updated_at updated,c.tokens FROM knowledge_chunks c JOIN knowledge_items i ON c.item_id=i.id
 JOIN knowledge_docs d ON d.id=c.doc_id WHERE i.status NOT IN ('deleting','paused') AND d.status='indexed'`;
export function pending(conn: Connection, s: Space) {
  // Missing keys are the durable checkpoint. A concurrent edit makes the row eligible again.
  return conn
    .prepare(
      `${memories} AND NOT EXISTS (SELECT 1 FROM ${table('memory', s.id)} v WHERE v.rowid=memories.seq)
 UNION ALL ${knowledge} AND NOT EXISTS (SELECT 1 FROM ${table('knowledge', s.id)} v WHERE v.rowid=c.id)
 ORDER BY updated DESC,seq DESC LIMIT ${batchSize}`,
    )
    .all() as Row[];
}
export function progress(conn: Connection, id: string) {
  const done = Number(
    conn
      .prepare(
        `SELECT (SELECT count(*) FROM ${table('memory', id)})+(SELECT count(*) FROM ${table('knowledge', id)})`,
      )
      .pluck()
      .get(),
  );
  const total = Number(
    conn
      .prepare(
        "SELECT (SELECT count(*) FROM memories WHERE status='active')+(SELECT count(*) FROM knowledge_chunks)",
      )
      .pluck()
      .get(),
  );
  return Math.min(1, done / Math.max(total, 1));
}
function rows(conn: Connection, corpus: Corpus, seqs: readonly number[]) {
  const sql = corpus === 'memory' ? memories + ' AND seq' : knowledge + ' AND c.id';
  return conn
    .prepare(sql + ' IN (SELECT value FROM json_each(?))')
    .all(JSON.stringify(seqs)) as Row[];
}
function key(s: Space, r: Row) {
  return r.corpus === 'knowledge' ? chunkKey(s, r) : 'mem-' + r.seq;
}
function insert(d: EmbeddingDeps, tx: WriteTx, s: Space, r: Row, vector: Float32Array) {
  const { owner, corpus, seq } = r;
  const name = table(corpus, s.id);
  const bytes = vector.byteLength;
  if (owner !== 'ws' && corpus === 'knowledge') d.quota.assertQuota(owner, bytes);
  tx.conn
    .prepare(
      `INSERT INTO ${name}(rowid,${partition(corpus)},embedding) VALUES(CAST(? AS INTEGER),?,?)`,
    )
    .run(seq, owner, vector);
  if (owner !== 'ws') d.quota.applyDelta(tx, owner, { [corpus]: bytes });
  if (corpus === 'knowledge') saveChunk(tx, s, key(s, r), vector, d.clock.now());
}
export function reuse(d: EmbeddingDeps, tx: WriteTx, s: Space, seqs: readonly number[]) {
  for (const r of rows(tx.conn, 'knowledge', seqs)) {
    const vector = cachedChunk(tx.conn, s, key(s, r));
    if (vector) insert(d, tx, s, r, vector);
  }
}
function unique(d: EmbeddingDeps, s: Space, batch: Row[]) {
  const vectors = new Map<string, Float32Array>();
  const needed = new Map<string, Row>();
  for (const row of batch) {
    const k = key(s, row);
    if (needed.has(k) || vectors.has(k)) continue;
    const hit = row.corpus === 'knowledge' && cachedChunk(d.db.conn, s, k);
    if (hit) vectors.set(k, hit);
    else needed.set(k, row);
  }
  return { vectors, missing: [...needed.values()] };
}
function saveCurrent(d: EmbeddingDeps, s: Space, batch: Row[], vectors: Map<string, Float32Array>) {
  d.db.write((tx) => {
    for (const r of batch) {
      const [now] = rows(tx.conn, r.corpus, [r.seq]);
      if (
        !now ||
        now.hash !== r.hash ||
        now.text !== r.text ||
        now.headingPath !== r.headingPath ||
        now.owner !== r.owner
      )
        continue;
      if (tx.conn.prepare(`SELECT 1 FROM ${table(r.corpus, s.id)} WHERE rowid=?`).get(r.seq))
        continue;
      insert(d, tx, s, r, vectors.get(key(s, r))!);
    }
    notify(d, tx);
  });
}
export function activate(d: EmbeddingDeps, s: Space) {
  d.db.write((tx) => {
    retire(d, tx);
    tx.conn
      .prepare("UPDATE embedding_spaces SET state='active',activated_at=? WHERE id=?")
      .run(d.clock.now(), s.id);
    publishEvent(d, tx, 'embedding.space_activated', 'system', { spaceId: s.id });
    notify(d, tx);
  });
}
export async function indexBatch(d: EmbeddingDeps, s: Space, batch: Row[], signal: AbortSignal) {
  const current = () =>
    !signal.aborted && s.state !== 'retired' && findSpace(d.db.conn, s.state)?.id === s.id;
  const { vectors, missing } = unique(d, s, batch);
  if (missing.length) {
    const tokens = missing.reduce(
      (sum, r) => sum + (r.corpus === 'memory' ? d.estimateTokens(passage(r)) : r.tokens),
      0,
    );
    const allowed = await permit(d, s, tokens);
    if (!current()) return false;
    if (!allowed) {
      if (s.state === 'building')
        d.db.write((tx) => {
          pause(d, tx, s.id, 'budget');
          notify(d, tx);
        });
      return false;
    }
    const responses = await embed(d, s, missing.map(passage), 'passage', signal);
    if (!current()) return false;
    missing.forEach((r, i) => vectors.set(key(s, r), responses[i]!));
  }
  saveCurrent(d, s, batch, vectors);
  return true;
}
