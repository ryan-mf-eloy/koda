import * as z from 'zod';
import Database from 'better-sqlite3';
import { KnowledgeIdSchema } from '@koda/contracts/entities/knowledge';
import { idSchema } from '@koda/contracts/schemas/ids';
import { vectorAvailable, enableVectors, type Db } from '../db';
import {
  rank,
  table,
  findSpace,
  localProfile,
  normalize,
  createTables,
  type RankRequest,
} from '../memory';

const CopyRow = z.object({
  seq: z.int().positive(),
  doc: z.int().positive(),
  ord: z.int().nonnegative(),
  item: KnowledgeIdSchema,
  agent: idSchema('agt'),
  title: z.string().max(4096),
  url: z.string().max(8192).nullable(),
  text: z.string().max(65536),
  heading: z.string().max(4096),
  brand: z.string().max(200).nullable(),
  location: z.string().max(8192),
  tainted: z.int().min(0).max(1),
  updated: z.int(),
  embedding: z.array(z.number()).length(384).optional(),
});
export type Snippet = z.output<typeof CopyRow>;
const Copy = z.strictObject({
  agentId: idSchema('agt'),
  space: idSchema('ems').optional(),
  revision: z.string().optional(),
  chunks: z.array(CopyRow).max(100000),
});
export type KnowledgeCopy = z.output<typeof Copy>;
export const select = `SELECT c.id seq,c.agent_id agent,c.doc_id doc,c.ord,c.item_id item,c.heading_path heading,c.text,d.title,d.url,i.source_brand brand,
 CASE WHEN i.origin IN ('upload','local-folder','git') THEN i.name ELSE i.location END location,
 (i.force_taint=1 OR d.tainted=1 OR i.origin IN ('url','connector','git')) tainted,i.updated_at updated
 FROM knowledge_chunks c JOIN knowledge_docs d ON d.id=c.doc_id AND d.item_id=c.item_id
 JOIN knowledge_items i ON i.id=c.item_id AND i.agent_id=c.agent_id WHERE i.status!='deleting' AND d.status='indexed' AND c.agent_id=?`;
export function copyForHost(db: Db, agentId: string): KnowledgeCopy {
  const rows = db.conn
    .prepare(select + ' AND i.host_copy=1 ORDER BY c.id')
    .all(agentId) as Snippet[];
  const s = findSpace(db.conn, 'active');
  if (
    !s ||
    s.kind !== 'local' ||
    s.modelRevision !== localProfile.revision ||
    !vectorAvailable(db.conn)
  )
    return Copy.parse({ agentId, chunks: rows });
  const vector = db.conn
    .prepare(`SELECT embedding FROM ${table('knowledge', s.id)} WHERE agent_id=? AND rowid=?`)
    .pluck();
  for (const r of rows) {
    const bytes = vector.get(agentId, r.seq);
    if (Buffer.isBuffer(bytes))
      r.embedding = Array.from(new Float32Array(Uint8Array.from(bytes).buffer));
  }
  return Copy.parse({ agentId, chunks: rows, space: s.id, revision: s.modelRevision });
}
export type LocalSearch = (query: string) => Promise<Float32Array | undefined>;
export async function copied(raw: KnowledgeCopy, query: RankRequest, local?: LocalSearch) {
  const copy = Copy.parse(raw);
  if (copy.agentId !== query.agentId) return [];
  const vector =
    local && copy.space && copy.revision === localProfile.revision
      ? await local(query.query).catch(() => undefined)
      : undefined;
  const conn = new Database(':memory:');
  try {
    conn.exec(`CREATE TABLE knowledge_items(id TEXT PRIMARY KEY,agent_id TEXT,status TEXT,updated_at INTEGER);
 CREATE TABLE knowledge_docs(id INTEGER PRIMARY KEY,status TEXT);
 CREATE TABLE knowledge_chunks(id INTEGER PRIMARY KEY,item_id TEXT,agent_id TEXT,doc_id INTEGER);
 CREATE VIRTUAL TABLE knowledge_chunks_fts USING fts5(heading_path,text)`);
    const item = conn.prepare("INSERT OR IGNORE INTO knowledge_items VALUES(?,?,'indexed',?)");
    const doc = conn.prepare("INSERT OR IGNORE INTO knowledge_docs VALUES(?,'indexed')");
    const chunk = conn.prepare('INSERT INTO knowledge_chunks VALUES(?,?,?,?)');
    const index = conn.prepare(
      'INSERT INTO knowledge_chunks_fts(rowid,heading_path,text) VALUES(?,?,?)',
    );
    const space = vector && enableVectors(conn) ? copy.space : undefined;
    if (space) createTables(conn, space, 384);
    const add = space
      ? conn.prepare(
          `INSERT INTO ${table('knowledge', space)}(rowid,agent_id,embedding) VALUES(CAST(? AS INTEGER),?,?)`,
        )
      : null;
    const entries = new Map<number, Snippet>();
    conn.transaction(() => {
      for (const r of copy.chunks) {
        if (r.agent !== query.agentId) continue;
        entries.set(r.seq, r);
        item.run(r.item, r.agent, r.updated);
        doc.run(r.doc);
        chunk.run(r.seq, r.item, r.agent, r.doc);
        index.run(r.seq, r.heading, r.text);
        if (add && r.embedding) add.run(r.seq, r.agent, normalize(r.embedding, 384));
      }
    })();
    conn.pragma('query_only=ON');
    return rank(conn, {
      ...query,
      ...(space && vector
        ? {
            vector: {
              id: space,
              embedding: normalize(vector, 384),
              floor: localProfile.recallFloor,
              isolated: localProfile.vectorOnlyFloor,
            },
          }
        : {}),
    }).map((h) => ({ ...entries.get(h.seq)!, score: h.score }));
  } finally {
    conn.close();
  }
}
