import { chmodSync } from 'node:fs';
import Database from 'better-sqlite3';
import { KodaError, type Clock, type Logger } from '../kernel';
import type { Db, WriteTx } from './ports';

const MIN_SQLITE = [3, 45, 0] as const;
const SLOW_TX_MS = 25;

/** Writer pragmas (L02 §5.2). */
const WRITER_PRAGMAS = [
  'journal_mode = WAL',
  'synchronous = NORMAL',
  'foreign_keys = ON',
  'busy_timeout = 0',
  'temp_store = MEMORY',
  'cache_size = -65536',
  'mmap_size = 268435456',
  'wal_autocheckpoint = 1000',
  'journal_size_limit = 67108864',
  'trusted_schema = OFF',
];

function sqliteVersionOk(version: string): boolean {
  const parts = version.split('.').map(Number);
  for (let i = 0; i < MIN_SQLITE.length; i++) {
    const have = parts[i] ?? 0;
    if (have !== (MIN_SQLITE[i] ?? 0)) return have > (MIN_SQLITE[i] ?? 0);
  }
  return true;
}

function isThenable(value: unknown): boolean {
  return typeof (value as { then?: unknown } | null)?.then === 'function';
}

export interface OpenDbOptions {
  clock: Clock;
  logger: Logger;
}

/** Opens the writer connection on `file` with the L02 §5.2 pragmas. File mode 0600 on POSIX. */
export function openDb(file: string, { clock, logger }: OpenDbOptions): Db {
  const conn = new Database(file);
  if (process.platform !== 'win32' && file !== ':memory:') chmodSync(file, 0o600);
  const version = conn.prepare('select sqlite_version() as v').pluck().get() as string;
  if (!sqliteVersionOk(version)) {
    conn.close();
    throw new KodaError('db.sqlite_too_old', { detail: `sqlite ${version}` });
  }
  for (const pragma of WRITER_PRAGMAS) conn.pragma(pragma);

  let inWrite = false;
  return {
    conn,
    write<T>(fn: (tx: WriteTx) => T): T {
      if (inWrite) throw new KodaError('core.internal', { detail: 'nested db.write' });
      const hooks: (() => void)[] = [];
      const tx: WriteTx = { conn, afterCommit: (hook) => hooks.push(hook) };
      const started = clock.now();
      inWrite = true;
      conn.exec('BEGIN IMMEDIATE');
      let result: T;
      try {
        result = fn(tx);
        if (isThenable(result)) {
          throw new KodaError('core.internal', { detail: 'db.write callback must be synchronous' });
        }
        conn.exec('COMMIT');
      } catch (error) {
        if (conn.inTransaction) conn.exec('ROLLBACK');
        throw error;
      } finally {
        inWrite = false;
      }
      const ms = clock.now() - started;
      if (ms > SLOW_TX_MS) logger.warn('slow write transaction', { ms });
      for (const hook of hooks) hook();
      return result;
    },
    close() {
      if (conn.open) conn.close();
    },
  };
}
