import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import { openDb, runMigrations, type Migration } from '../db';
import { createLogger, type Clock } from '../kernel';

/**
 * The normalised `sqlite_schema` hash of L02 §5.4 (`KNOWN_MIGRATIONS[head].schemaHash`). The
 * binary does not embed the table yet (no build step in M1), so it is computed on first use by
 * applying the known migrations up to `head` to an in-memory database, and cached.
 */
/**
 * Internal tables SQLite creates on its own (`AUTOINCREMENT`, `ANALYZE`), left out of the hash.
 * Nothing else is: a name filter such as `like 'sqlite_%'` reads `_` as a wildcard, and a crafted
 * file can hold any `sqlite_schema` row, even a trigger under a reserved `sqlite_` name (review
 * M1 #2), so every other object — autoindexes included — is hashed.
 */
const SQLITE_INTERNAL_TABLES = [
  'sqlite_sequence',
  'sqlite_stat1',
  'sqlite_stat2',
  'sqlite_stat3',
  'sqlite_stat4',
];

export function schemaHashOf(conn: Database.Database): string {
  const rows = conn
    .prepare(
      `select type, name, tbl_name, sql from sqlite_schema
       where not (type = 'table' and name in (${SQLITE_INTERNAL_TABLES.map(() => '?').join(', ')}))
       order by type, name`,
    )
    .all(...SQLITE_INTERNAL_TABLES) as {
    type: string;
    name: string;
    tbl_name: string;
    sql: string | null;
  }[];
  const normal = rows.map((r) => [
    r.type,
    r.name,
    r.tbl_name,
    (r.sql ?? '').replace(/\s+/g, ' ').trim(),
  ]);
  return createHash('sha256').update(JSON.stringify(normal)).digest('hex');
}

export interface KnownSchemas {
  /** Every migration id this binary knows, ascending. */
  heads(): readonly string[];
  isKnown(head: string): boolean;
  hashAt(head: string): string;
  current(): string;
}

export function createKnownSchemas(migrations: readonly Migration[], clock: Clock): KnownSchemas {
  const ids = migrations.map((m) => m.id).sort();
  const cache = new Map<string, string>();
  const logger = createLogger({ clock, sinks: [], level: 'error' });
  return {
    heads: () => ids,
    isKnown: (head) => ids.includes(head),
    current: () => ids.at(-1) ?? '',
    hashAt(head) {
      const hit = cache.get(head);
      if (hit) return hit;
      const db = openDb(':memory:', { clock, logger });
      try {
        runMigrations(db, {
          migrations: migrations.filter((m) => m.id <= head),
          appVersion: 'schema-hash',
          clock,
          logger,
          backupDir: '',
          dbFile: ':memory:',
        });
        const hash = schemaHashOf(db.conn);
        cache.set(head, hash);
        return hash;
      } finally {
        db.close();
      }
    },
  };
}
