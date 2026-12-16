import { setImmediate as yieldTurn } from 'node:timers/promises';
import type { PausedEstimate } from '@koda/contracts/entities/memory';
import type { WriteTx } from '../db';
import type { EmbeddingDeps } from './runtime-ports';
import { digest, embed } from './inference';
import { findSpace, threshold, type Space } from './spaces';
import { table, normalize, type Connection } from './vector-tables';

export interface ChunkInput {
  hash: string;
  headingPath: string;
  text: string;
  tokens: number;
}
export const batchSize = 64;
export function chunkKey(s: Space, c: ChunkInput) {
  return digest([s.modelRevision, s.dimensions, c.hash, c.headingPath, c.text]);
}
export function passage(c: ChunkInput) {
  return c.headingPath + '\n' + c.text;
}
export function chunkReader(conn: Connection, s: Space) {
  const cache = conn
    .prepare('SELECT vector FROM embedding_cache WHERE space_id=? AND text_hash=?')
    .pluck();
  // Start with the indexed hash so vec0 receives a rowid lookup even on a cold cache.
  const durable = conn
    .prepare(
      `SELECT v.embedding FROM knowledge_chunks AS source
    JOIN knowledge_docs AS doc ON doc.id=source.doc_id
    CROSS JOIN ${table('knowledge', s.id)} AS v
    WHERE source.chunk_hash=? AND source.heading_path=? AND source.text=?
      AND doc.status='indexed' AND v.rowid=source.id LIMIT 1`,
    )
    .pluck();
  return (chunk: ChunkInput, key: string) =>
    decodeVector(cache.get(s.id, key), s) ??
    decodeVector(durable.get(chunk.hash, chunk.headingPath, chunk.text), s);
}
function decodeVector(bytes: unknown, s: Space) {
  if (!Buffer.isBuffer(bytes) || bytes.byteLength !== s.dimensions * 4) return;
  try {
    return normalize(
      new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)),
      s.dimensions,
    );
  } catch {
    return;
  }
}
export function chunkWriter(tx: WriteTx, s: Space) {
  const statement = tx.conn.prepare(
    `INSERT INTO embedding_cache(space_id,text_hash,vector,last_used_at) VALUES(?,?,?,?)
 ON CONFLICT(space_id,text_hash) DO UPDATE SET last_used_at=excluded.last_used_at,vector=excluded.vector`,
  );
  return (key: string, vector: Float32Array, now: number) => statement.run(s.id, key, vector, now);
}
export function permit(d: EmbeddingDeps, s: Space, tokens: number) {
  return s.providerId ? d.provider.permit(s.providerId, s.model, tokens) : true;
}
export interface ChunkConsent {
  revision: string;
  approved(estimateId: string): boolean;
}
export interface Prepared {
  remainder?: string | undefined;
  paused?: PausedEstimate;
  spaceId?: string;
}
function pendingChunks(d: EmbeddingDeps, s: Space, chunks: readonly ChunkInput[]) {
  const read = chunkReader(d.db.conn, s);
  const pending = new Map<string, ChunkInput>();
  for (const chunk of chunks) {
    const key = chunkKey(s, chunk);
    if (!pending.has(key) && !read(chunk, key)) pending.set(key, chunk);
  }
  return [...pending];
}
export async function prepareChunks(
  d: EmbeddingDeps,
  s: Space | undefined,
  chunks: readonly ChunkInput[],
  consent: ChunkConsent,
  signal: AbortSignal,
): Promise<Prepared> {
  signal.throwIfAborted();
  if (!s) return {};
  const rows = pendingChunks(d, s, chunks);
  const isCurrent = () => findSpace(d.db.conn, 'active')?.id === s.id;
  const estimate = (pending: typeof rows) => {
    const tokens = pending.reduce((sum, [, c]) => sum + c.tokens, 0);
    const costMicro = s.providerId ? d.provider.estimateCost(s.providerId, s.model, tokens) : 0;
    const estimateId =
      s.providerId && tokens > threshold
        ? digest([
            'embedding',
            consent.revision,
            s.id,
            s.providerId,
            s.model,
            s.modelRevision,
            tokens,
            String(costMicro),
            ...pending.map(([key]) => key),
          ])
        : undefined;
    return { tokens, costMicro, estimateId };
  };
  const { tokens, costMicro, estimateId } = estimate(rows);
  const modelId = s.model;
  if (estimateId && !consent.approved(estimateId))
    return {
      paused: { reason: 'confirm', purpose: 'embedding', modelId, tokens, costMicro, estimateId },
    };
  for (let i = 0; i < rows.length; i += batchSize) {
    await yieldTurn();
    signal.throwIfAborted();
    if (!isCurrent()) return {};
    const batch = rows.slice(i, i + batchSize);
    if (
      !(await permit(
        d,
        s,
        batch.reduce((sum, [, c]) => sum + c.tokens, 0),
      ))
    ) {
      const remaining = estimate(rows.slice(i));
      return {
        paused: {
          reason: 'budget',
          purpose: 'embedding',
          modelId,
          tokens: remaining.tokens,
          costMicro: remaining.costMicro,
        },
        remainder:
          estimateId && estimate(rows).estimateId === estimateId ? remaining.estimateId : undefined,
      };
    }
    if (!isCurrent()) return {};
    const vectors = await embed(
      d,
      s,
      batch.map(([, chunk]) => passage(chunk)),
      'passage',
      signal,
    );
    if (!isCurrent()) return {};
    d.db.write((tx) => {
      const save = chunkWriter(tx, s);
      batch.forEach(([key], index) => save(key, vectors[index]!, d.clock.now()));
    });
  }
  return { spaceId: s.id };
}
