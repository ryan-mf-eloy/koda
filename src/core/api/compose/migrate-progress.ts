import type { Db, Migration } from '../../db';
import type { BootProgress } from './types';

/** What step 5 of L01 §5.2 has to do on this database. */
export interface PendingWork {
  /** Migrations not yet applied. */
  pending: number;
  /** A pre-migrate backup runs first (the database already has migrations, L02 §5.4). */
  backup: boolean;
}

/** Migrations not yet applied (every one on a new database), and whether a backup precedes them. */
export function pendingWork(db: Db, migrations: readonly Migration[], dbFile: string): PendingWork {
  let done: Set<string>;
  try {
    done = new Set(db.conn.prepare('select id from schema_migrations').pluck().all() as string[]);
  } catch {
    done = new Set();
  }
  const pending = migrations.filter((m) => !done.has(m.id)).length;
  return { pending, backup: pending > 0 && done.size > 0 && dbFile !== ':memory:' };
}

/**
 * Runs step 5 of L01 §5.2 with `boot.progress` (§3.6): `{ phase: 'backup' }` before the
 * pre-migrate backup, then `{ phase: 'migrate', step, of }` as each migration starts. The migration
 * runner applies each migration in its own `db.write` (L02 §5.4), so `run` gets a `Db` that reports
 * every write it opens as the start of the next step.
 *
 * Step 5 is synchronous on the Core thread (the backup's `VACUUM INTO` included): a progress
 * message goes out at each step boundary, but no 10 s timer can fire inside one step, so a single
 * step longer than the supervisor's 30 s start timer still gets the Core killed (L01 §11).
 */
export function migrateWithProgress<T>(
  db: Db,
  work: PendingWork,
  progress: ((progress: BootProgress) => void) | undefined,
  run: (db: Db) => T,
): T {
  if (!progress || work.pending === 0) return run(db);
  if (work.backup) progress({ phase: 'backup', step: 0, of: 1 });
  let step = 0;
  const observed: Db = {
    conn: db.conn,
    write(fn) {
      progress({ phase: 'migrate', step: Math.min(step, work.pending - 1), of: work.pending });
      step += 1;
      return db.write(fn);
    },
    setBeforeCommit: (hook) => db.setBeforeCommit(hook),
    whenIdle: (fn) => db.whenIdle(fn),
    writeDurable: (fn) => db.writeDurable(fn),
    writeBatches: (rows, fn, options) => db.writeBatches(rows, fn, options),
    close: () => db.close(),
  };
  return run(observed);
}
