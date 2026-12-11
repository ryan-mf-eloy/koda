import { join } from 'node:path';
import { tempDir, testKernel } from '../kernel/testing';
import { createChangeFeed } from './change-feed';
import { MIGRATIONS, SCHEMA_HEAD, type Migration } from './migrations';
import { runMigrations } from './migrate';
import { openDb } from './sqlite';

/**
 * Test helpers for the database. Test-only: not in `index.ts`. ESLint lets `*.test.ts` files of
 * any Core module import this file (and `core/api/testing.ts`), and nothing else.
 */

/** The newest migration id this binary knows (the `schema.head` after migrating). */
export { MIGRATIONS, SCHEMA_HEAD };

export interface MigratedTestDbOptions {
  /** Migrations to apply instead of the full list (e.g. a milestone's schema). */
  migrations?: readonly Migration[];
}

/** A migrated database in a temp dir with the fake kernel. Call `close()` in `afterEach`. */
export function migratedTestDb(options: MigratedTestDbOptions = {}) {
  const dir = tempDir();
  const kernel = testKernel();
  const file = join(dir.path, 'koda.db');
  const db = openDb(file, kernel);
  runMigrations(db, {
    migrations: options.migrations ?? MIGRATIONS,
    appVersion: 'test',
    clock: kernel.clock,
    logger: kernel.logger,
    backupDir: dir.path,
    dbFile: file,
  });
  const feed = createChangeFeed({ db, clock: kernel.clock, bus: kernel.bus });
  return {
    ...kernel,
    db,
    feed,
    file,
    dir: dir.path,
    close() {
      db.close();
      dir.cleanup();
    },
  };
}

export type MigratedTestDb = ReturnType<typeof migratedTestDb>;
