import { copyFileSync, existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { openDb, runMigrations, type Db } from '../db';
import { MIGRATIONS, migratedTestDb, type MigratedTestDb } from '../db/testing';
import { tempDir, testKernel } from '../kernel/testing';
import { createKnownSchemas, schemaHashOf } from './schema-hash';

const kernel = testKernel();
const schemas = createKnownSchemas(MIGRATIONS, kernel.clock);
let fresh: MigratedTestDb;
beforeAll(() => {
  fresh = migratedTestDb();
});
afterAll(() => fresh.close());

function withDatabase(file: string, run: (db: Db) => void) {
  const db = openDb(file, kernel);
  try {
    run(db);
  } finally {
    db.close();
  }
}

function objects(db: Db) {
  // ANALYZE can add statistics to a released fixture. All application objects must match.
  return db.conn
    .prepare(
      "select type, name, tbl_name, sql from sqlite_schema where name not glob 'sqlite_stat[1-4]' order by type, name",
    )
    .all();
}

function releasedFixtures() {
  const root = resolve(import.meta.dirname, '../../..');
  return ['test/fixtures/db', 'src/core/db/fixtures'].flatMap((path) => {
    const dir = join(root, path);
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(?:db|sqlite|sqlite3)$/.test(file))
      .map((file) => ({ name: join(path, file), source: join(dir, file) }));
  });
}

// Generate a database for every known head as well, including intermediate unreleased schemas.
const fixtures = [...schemas.heads().map((head) => ({ name: head, head })), ...releasedFixtures()];

it.each(fixtures)(
  'L02 AC 5: upgrading $name yields the fresh schema and known hashes',
  (fixture) => {
    const dir = tempDir();
    const file = join(dir.path, 'koda.db');
    const options = {
      appVersion: 'test',
      clock: kernel.clock,
      logger: kernel.logger,
      dbFile: file,
      backupDir: dir.path,
    };
    try {
      if ('source' in fixture) {
        copyFileSync(fixture.source, file);
      } else {
        withDatabase(file, (initial) => {
          const migrations = MIGRATIONS.filter((m) => m.id <= fixture.head);
          expect(runMigrations(initial, { ...options, migrations }).head).toBe(fixture.head);
        });
      }
      withDatabase(file, (db) => {
        const head = db.conn.prepare('select max(id) from schema_migrations').pluck().get();
        if (typeof head !== 'string' || !schemas.isKnown(head))
          throw new Error('Unknown fixture head');
        expect(schemaHashOf(db.conn)).toBe(schemas.hashAt(head));
        const result = runMigrations(db, { ...options, migrations: MIGRATIONS });
        expect(result.applied).toEqual(schemas.heads().filter((id) => id > head));
        expect(result.head).toBe(schemas.current());
        expect(objects(db)).toEqual(objects(fresh.db));
        expect(schemaHashOf(db.conn)).toBe(schemas.hashAt(schemas.current()));
        expect(db.conn.pragma('quick_check', { simple: true })).toBe('ok');
        expect(db.conn.pragma('foreign_key_check')).toEqual([]);
      });
    } finally {
      dir.cleanup();
    }
  },
);
