import Database from 'better-sqlite3';
import * as z from 'zod';
import { MemoryIdSchema, MemoryTextSchema } from '@koda/contracts/entities/memory';
import { idSchema } from '@koda/contracts/schemas/ids';
import { enableVectors, vectorAvailable } from '../db';
import { toIso } from '../kernel';
import { agent, textOf, type Row } from './rows';
import { findSpace, localProfile } from './spaces';
import { table, createTables, normalize, SpaceId } from './vector-tables';
import { rank, type RankRequest } from './ranking';
import type { MemoryDeps } from './ports';
const Entry = MemoryTextSchema.extend({
  memory_id: MemoryIdSchema,
  scope: z.literal('agent'),
  updated_at: z.iso.datetime(),
  pinned: z.boolean(),
  vector: z.array(z.number()).length(localProfile.dimensions).optional(),
});
const Snapshot = z.strictObject({
  agentId: idSchema('agt'),
  entries: z.array(Entry).max(2000),
  space: SpaceId.optional(),
  revision: z.string().optional(),
});
export type Snapshot = z.output<typeof Snapshot>;
export type LocalQuery = (query: string) => Promise<Float32Array | undefined>;

export function snapshot(d: MemoryDeps, agentId: string): Snapshot {
  const conn = d.db.conn;
  if (!agent(conn, agentId).memory_enabled) return Snapshot.parse({ agentId, entries: [] });
  const rows = conn
    .prepare(
      `SELECT * FROM memories WHERE agent_id=? AND scope='agent' AND status='active'
 AND (tainted=0 OR reviewed_at IS NOT NULL) ORDER BY updated_at DESC,seq DESC LIMIT 2000`,
    )
    .all(agentId) as Row[];
  const space = findSpace(conn, 'active');
  const local =
    space?.kind === 'local' &&
    space.modelRevision === localProfile.revision &&
    vectorAvailable(conn)
      ? space
      : null;
  const get = local
    ? conn.prepare(`SELECT embedding FROM ${table('memory', local.id)} WHERE rowid=?`).pluck()
    : null;
  const entries = rows.map((r) => {
    const bytes = get?.get(r.seq);
    const vector =
      bytes instanceof Uint8Array
        ? Array.from(
            normalize(new Float32Array(Uint8Array.from(bytes).buffer), localProfile.dimensions),
          )
        : null;
    return {
      ...textOf(r),
      memory_id: r.id,
      scope: 'agent',
      updated_at: toIso(r.updated_at),
      pinned: !!r.pinned,
      ...(vector ? { vector } : {}),
    };
  });
  return Snapshot.parse({
    agentId,
    entries,
    ...(local ? { space: local.id, revision: localProfile.revision } : {}),
  });
}

async function queryVector(copy: Snapshot, query: string, local?: LocalQuery) {
  if (!local || !copy.space || copy.revision !== localProfile.revision) return;
  try {
    const vector = await local(query);
    if (vector)
      return {
        id: copy.space,
        embedding: normalize(vector, localProfile.dimensions),
        floor: localProfile.recallFloor,
        isolated: localProfile.vectorOnlyFloor,
      };
  } catch {
    /* A missing local model leaves FTS available. */
  }
}

// Rebuild indexes from typed records. Never open a database image supplied over the link.
export async function fromSnapshot(
  raw: Snapshot,
  input: Pick<RankRequest, 'agentId' | 'mode' | 'kind' | 'query' | 'limit'>,
  local?: LocalQuery,
) {
  const copy = Snapshot.parse(raw);
  if (copy.agentId !== input.agentId) return [];
  const query = await queryVector(copy, input.query, local);
  const conn = new Database(':memory:');
  try {
    const vector = query && enableVectors(conn) ? query : null;
    conn.exec(`CREATE TABLE memories(seq INTEGER PRIMARY KEY, agent_id TEXT,updated_at INTEGER,kind TEXT,pinned INTEGER,status TEXT);
 CREATE VIRTUAL TABLE memories_fts USING fts5(title,content)`);
    const insert = conn.prepare("INSERT INTO memories VALUES(?,?,?,?,?,'active')");
    const index = conn.prepare('INSERT INTO memories_fts(rowid,title,content) VALUES (?,?,?)');
    if (vector) createTables(conn, vector.id, localProfile.dimensions);
    const add = vector
      ? conn.prepare(
          `INSERT INTO ${table('memory', vector.id)}(rowid,agent_key,embedding) VALUES(CAST(? AS INTEGER),?,?)`,
        )
      : null;
    const size = copy.entries.length;
    conn.transaction(() =>
      copy.entries.forEach((r, i) => {
        const seq = size - i;
        insert.run(seq, copy.agentId, Date.parse(r.updated_at), r.kind, Number(r.pinned));
        index.run(seq, r.title, r.content);
        if (add && r.vector)
          add.run(seq, copy.agentId, normalize(r.vector, localProfile.dimensions));
      }),
    )();
    conn.pragma('query_only=ON');
    return rank(conn, { ...input, corpus: 'memory', ...(vector ? { vector } : {}) }).flatMap(
      (hit) => {
        const r = copy.entries[size - hit.seq];
        return r
          ? [{ ...textOf(r), memory_id: r.memory_id, scope: r.scope, updatedAt: r.updated_at }]
          : [];
      },
    );
  } finally {
    conn.close();
  }
}
