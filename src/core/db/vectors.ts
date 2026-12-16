import { createRequire } from 'node:module';
import type * as SqliteVec from 'sqlite-vec';
import type { Db } from './ports';

const bundled = createRequire(import.meta.url);

export function vectorAvailable(conn: Db['conn']): boolean {
  try {
    return conn.prepare('SELECT vec_version()').pluck().get() === 'v0.1.9';
  } catch {
    return false;
  }
}

/** A missing platform binary must not prevent boot or FTS recovery. */
export function enableVectors(conn: Db['conn']): boolean {
  try {
    const vectors = bundled('sqlite-vec') as typeof SqliteVec;
    vectors.load(conn);
    return vectorAvailable(conn);
  } catch {
    return false;
  }
}
