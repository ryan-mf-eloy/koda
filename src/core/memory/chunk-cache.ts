import { setImmediate as yieldTurn } from 'node:timers/promises';
import type { PausedEstimate } from '@koda/contracts/entities/memory';
import type { WriteTx } from '../db';
import type { EmbeddingDeps } from './runtime-ports';
import { digest, embed } from './inference';
import { findSpace, threshold, type Space } from './spaces';
import { normalize, type Connection } from './vector-tables';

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
export function cachedChunk(conn: Connection, s: Space, key: string) {
  const bytes = conn
    .prepare('SELECT vector FROM embedding_cache WHERE space_id=? AND text_hash=?')
    .pluck()
    .get(s.id, key);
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
export function saveChunk(tx: WriteTx, s: Space, key: string, vector: Float32Array, now: number) {
  tx.conn
    .prepare(
      `INSERT INTO embedding_cache(space_id,text_hash,vector,last_used_at) VALUES(?,?,?,?)
 ON CONFLICT(space_id,text_hash) DO UPDATE SET last_used_at=excluded.last_used_at,vector=excluded.vector`,
    )
    .run(s.id, key, vector, now);
}
export function permit(d: EmbeddingDeps, s: Space, tokens: number) {
  return s.providerId ? d.provider.permit(s.providerId, s.model, tokens) : true;
}
export interface Prepared {
  paused?: PausedEstimate;
  spaceId?: string;
}
export async function prepareChunks(
  d: EmbeddingDeps,
  s: Space | undefined,
  chunks: readonly ChunkInput[],
  confirm: boolean,
  signal: AbortSignal,
): Promise<Prepared> {
  signal.throwIfAborted();
  if (!s) return {};
  const pending = new Map<string, ChunkInput>();
  for (const chunk of chunks) {
    const key = chunkKey(s, chunk);
    if (!pending.has(key) && !cachedChunk(d.db.conn, s, key)) pending.set(key, chunk);
  }
  const rows = [...pending];
  const tokens = rows.reduce((sum, [, c]) => sum + c.tokens, 0);
  const costMicro = s.providerId ? d.provider.estimateCost(s.providerId, s.model, tokens) : 0;
  if (s.providerId && tokens > threshold && !confirm)
    return { paused: { reason: 'confirm', tokens, costMicro } };
  for (let i = 0; i < rows.length; i += batchSize) {
    await yieldTurn();
    signal.throwIfAborted();
    if (findSpace(d.db.conn, 'active')?.id !== s.id) return {};
    const batch = rows.slice(i, i + batchSize);
    if (
      !(await permit(
        d,
        s,
        batch.reduce((sum, [, c]) => sum + c.tokens, 0),
      ))
    )
      return { paused: { reason: 'budget', tokens, costMicro } };
    if (findSpace(d.db.conn, 'active')?.id !== s.id) return {};
    const vectors = await embed(
      d,
      s,
      batch.map(([, chunk]) => passage(chunk)),
      'passage',
      signal,
    );
    if (findSpace(d.db.conn, 'active')?.id !== s.id) return {};
    d.db.write((tx) =>
      batch.forEach(([key], index) => saveChunk(tx, s, key, vectors[index]!, d.clock.now())),
    );
  }
  return { spaceId: s.id };
}
