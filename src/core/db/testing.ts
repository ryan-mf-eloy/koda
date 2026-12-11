import { join } from 'node:path';
import { tempDir, testKernel } from '../kernel/testing';
import { createChangeFeed } from './change-feed';
import { MIGRATIONS } from './migrations';
import { runMigrations } from './migrate';
import { openDb } from './sqlite';

/** A migrated database in a temp dir with the fake kernel. Test-only; not in `index.ts`. */
export function migratedTestDb() {
  const dir = tempDir();
  const kernel = testKernel();
  const file = join(dir.path, 'koda.db');
  const db = openDb(file, kernel);
  runMigrations(db, {
    migrations: MIGRATIONS,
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
