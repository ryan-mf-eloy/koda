import { createEventStore, type Db, type MigrateOptions, type MigrationStep } from '../../db';
import type { BootProgress, CorePorts } from './types';

/**
 * Step 5 of L01 §5.2 as `boot.progress` (§3.6): the migration runner reports each step as it
 * starts (`MigrateOptions.onStep`, L02 §5.4), and this maps it to `{ phase: 'backup', step: 0,
 * of: 1 }` before the pre-migrate backup and `{ phase: 'migrate', step, of }` per migration.
 *
 * Step 5 is synchronous on the Core thread (the backup's `VACUUM INTO` included): a progress
 * message goes out at each step boundary, but no 10 s timer can fire inside one step, so a single
 * step longer than the supervisor's 30 s start timer still gets the Core killed (L01 §11).
 */
export function bootProgressOf(
  progress: ((progress: BootProgress) => void) | undefined,
): ((step: MigrationStep) => void) | undefined {
  if (!progress) return undefined;
  return (step) =>
    progress(
      step.phase === 'backup'
        ? { phase: 'backup', step: 0, of: 1 }
        : { phase: 'migrate', step: step.index, of: step.of },
    );
}

/** `storage.migrated`, in the transaction of the last migration, so it is there exactly once. */
export function migratedEvent(
  db: Db,
  { clock, ids }: Pick<CorePorts, 'clock' | 'ids'>,
): NonNullable<MigrateOptions['onMigrated']> {
  return (tx, payload) =>
    createEventStore({ db, clock, ids }).append(tx, {
      name: 'storage.migrated',
      principal: 'system',
      payload,
    });
}
