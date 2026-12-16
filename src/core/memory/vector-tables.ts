import * as z from 'zod';
import { EmbeddingSpaceInfoSchema } from '@koda/contracts/entities/memory';
import type { Db } from '../db';
import type { Corpus } from './embedding-ports';
import { KodaError } from '../kernel';
import type { Vector } from './runtime-ports';

export type Connection = Db['conn'];
export const SpaceId = EmbeddingSpaceInfoSchema.shape.id;
export const Dimensions = EmbeddingSpaceInfoSchema.shape.dimensions;
export function vectorAvailable(conn: Connection) {
  try {
    return conn.prepare('SELECT vec_version()').pluck().get() === 'v0.1.9';
  } catch {
    return false;
  }
}

export function table(corpus: Corpus, id: string) {
  return (corpus === 'memory' ? 'vec_memory_' : 'vec_chunks_') + SpaceId.parse(id);
}
export function partition(corpus: Corpus) {
  return corpus === 'memory' ? 'agent_key' : 'agent_id';
}
export const corpora = ['memory', 'knowledge'] as const;
export function createTables(conn: Connection, id: string, dimensions: number) {
  for (const corpus of corpora) {
    conn.exec(`CREATE VIRTUAL TABLE ${table(corpus, id)} USING vec0(
   ${partition(corpus)} text partition key, embedding float[${Dimensions.parse(dimensions)}] distance_metric=cosine)`);
  }
}
export function dropTables(conn: Connection, id: string) {
  for (const corpus of corpora) conn.exec(`DROP TABLE IF EXISTS ${table(corpus, id)}`);
}
export function normalize(data: Vector, dimensions: number) {
  if (
    data.length !== dimensions ||
    !z.union([z.instanceof(Float32Array), z.array(z.number())]).safeParse(data).success
  )
    throw new KodaError('embedding.unavailable');
  const vector = Float32Array.from(data);
  const norm = Math.sqrt(vector.reduce((sum, x) => sum + x * x, 0));
  if (!Number.isFinite(norm) || !norm) throw new KodaError('embedding.unavailable');
  return vector.map((x) => x / norm);
}
