import * as z from 'zod';
import { MemoryEntrySchema } from '@koda/contracts/entities/memory';
import { ftsExpression } from './stopwords';
import { partition, SpaceId, table, type Connection } from './vector-tables';

export const RankInput = z.strictObject({
  corpus: z.enum(['memory', 'knowledge']),
  agentId: z.string().min(1).max(128),
  query: z.string().max(100_000),
  mode: z.enum(['auto', 'search']),
  limit: z.int().min(1).max(100),
  includeWorkspace: z.boolean().optional(),
  workspaceOnly: z.boolean().optional(),
  excludeTainted: z.boolean().optional(),
  kind: MemoryEntrySchema.shape.kind.optional(),
  itemIds: z.array(z.string().max(128)).max(200).optional(),
  vector: z
    .strictObject({
      id: SpaceId,
      embedding: z.instanceof(Float32Array),
      floor: z.number(),
      isolated: z.number(),
    })
    .optional(),
});
export type RankRequest = z.output<typeof RankInput>;
export const MatchSchema = z.strictObject({
  seq: z.int().positive(),
  score: z.number(),
  lexicalRank: z.int().positive().nullable(),
  vectorRank: z.int().positive().nullable(),
  cosine: z.number().nullable(),
});
interface Hit {
  seq: number;
  updated: number;
  cosine?: number;
}
const CANDIDATES = 50;
const RRF_K = 60;

function knowledgeScope(input: RankRequest) {
  return {
    source: `SELECT c.id seq,i.updated_at updated FROM knowledge_chunks c JOIN knowledge_items i ON c.item_id=i.id
 JOIN knowledge_docs d ON d.id=c.doc_id WHERE c.agent_id=? AND i.agent_id=c.agent_id AND i.status!='deleting'
 AND d.status='indexed' ${input.itemIds ? 'AND c.item_id IN (SELECT value FROM json_each(?))' : ''}`,
    args: input.itemIds ? [input.agentId, JSON.stringify(input.itemIds)] : [input.agentId],
    owners: [input.agentId],
    fts: 'knowledge_chunks_fts',
  };
}

function scope(input: RankRequest) {
  if (input.corpus === 'knowledge') return knowledgeScope(input);
  const owners = input.workspaceOnly
    ? ['ws']
    : input.includeWorkspace
      ? [input.agentId, 'ws']
      : [input.agentId];
  const agent = input.workspaceOnly
    ? "scope='workspace'"
    : input.includeWorkspace
      ? "(agent_id=? OR scope='workspace')"
      : 'agent_id=?';
  return {
    source: `SELECT seq,updated_at updated FROM memories WHERE status='active' AND ${agent}
 ${input.mode === 'auto' ? 'AND pinned=0' : ''} ${input.excludeTainted ? 'AND tainted=0' : ''} ${input.kind ? 'AND kind=?' : ''}`,
    args: [...(input.workspaceOnly ? [] : [input.agentId]), ...(input.kind ? [input.kind] : [])],
    owners,
    fts: 'memories_fts',
  };
}

function lexical(conn: Connection, input: RankRequest): Hit[] {
  const query = ftsExpression(input.query);
  if (!query) return [];
  const { source, args, fts } = scope(input);
  return conn
    .prepare(
      `SELECT seq,updated FROM ${fts} JOIN (${source}) ON seq=${fts}.rowid
 WHERE ${fts} MATCH ? ORDER BY bm25(${fts}),updated DESC,seq DESC LIMIT ${CANDIDATES}`,
    )
    .all(...args, query) as Hit[];
}

function nearest(conn: Connection, input: RankRequest): Hit[] {
  const vector = input.vector;
  if (!vector) return [];
  const { source, args, owners } = scope(input);
  const owner = partition(input.corpus);
  const index = table(input.corpus, vector.id);
  if (input.corpus === 'knowledge' && !input.itemIds) {
    // A partition can contain stale, staged or deleted rows. Only a complete
    // eligible top 50 proves that filtering first would return the same hits.
    const candidates = conn
      .prepare(
        `WITH hits AS MATERIALIZED (
 SELECT rowid,distance FROM ${index} WHERE embedding MATCH ? AND k=${CANDIDATES}
 AND agent_id=? ORDER BY distance)
 SELECT seq,updated,1-distance cosine FROM hits CROSS JOIN (${source}) ON seq=hits.rowid
 ORDER BY distance,updated DESC,seq DESC`,
      )
      .all(vector.embedding, input.agentId, ...args) as Required<Hit>[];
    if (candidates.length === CANDIDATES)
      return candidates.filter((hit) => hit.cosine >= vector.floor);
  }
  const rows = conn
    .prepare(
      `WITH eligible AS MATERIALIZED (${source}),
 hits AS MATERIALIZED (SELECT rowid,distance FROM ${index}
 WHERE embedding MATCH ? AND k=${CANDIDATES} AND ${owner} IN (${owners.map(() => '?').join(',')})
 AND rowid IN (SELECT seq FROM eligible) ORDER BY distance)
 SELECT seq,updated,1-distance cosine FROM hits JOIN eligible ON seq=hits.rowid
 WHERE 1-distance>=? ORDER BY distance,updated DESC,seq DESC`,
    )
    .all(...args, vector.embedding, ...owners, vector.floor);
  return rows as Hit[];
}

export function rank(conn: Connection, input: RankRequest) {
  const scores = new Map<number, z.output<typeof MatchSchema> & { updated: number }>();
  function add(hit: Hit, i: number, channel: 'lexicalRank' | 'vectorRank') {
    const current = scores.get(hit.seq) ?? {
      seq: hit.seq,
      updated: hit.updated,
      score: 0,
      lexicalRank: null,
      vectorRank: null,
      cosine: null,
    };
    current[channel] = i + 1;
    current.score += 1 / (RRF_K + i + 1);
    if (hit.cosine !== undefined) current.cosine = hit.cosine;
    scores.set(hit.seq, current);
  }
  lexical(conn, input).forEach((hit, i) => add(hit, i, 'lexicalRank'));
  nearest(conn, input).forEach((hit, i) => add(hit, i, 'vectorRank'));
  return [...scores.values()]
    .filter(
      (hit) =>
        input.mode === 'search' ||
        !input.vector ||
        (hit.cosine !== null && (hit.lexicalRank !== null || hit.cosine >= input.vector.isolated)),
    )
    .sort((a, b) => b.score - a.score || b.updated - a.updated || b.seq - a.seq)
    .slice(0, input.limit)
    .map(({ seq, score, lexicalRank, vectorRank, cosine }) => ({
      seq,
      score,
      lexicalRank,
      vectorRank,
      cosine,
    }));
}
