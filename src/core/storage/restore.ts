import { rmSync } from 'node:fs';
import { KodaError } from '../kernel';
import type { BackupFile } from './backups';
import type { ImportDeps } from './imports';
import { stageNext, writeMarker } from './replace';
import { sealNext } from './seal';
import type { KnownSchemas } from './schema-hash';

/**
 * `storage.restore` (L02 §4.4, §5.8) after the native confirm: the current database is kept as
 * `backups/manual/pre-restore-<ts>.db`, the backup is staged as `koda.db.next`, sealed with a new
 * `data.epoch`, and committed; the Core restarts and migrates it if it is older.
 *
 * M1 takes the foreign branch of §5.8 always: the same-machine test needs the row MAC (M3), and
 * the import sanitizers it would run are the empty M1 registry, so nothing is reset either way.
 */
export async function runRestore(
  deps: Omit<ImportDeps, 'blobs' | 'workspaceFolder'> & { schemas: KnownSchemas },
  backup: BackupFile,
): Promise<void> {
  const fault = async (point: string) => deps.fault?.(point);
  if (!deps.schemas.isKnown(backup.schemaHead)) {
    throw new KodaError('db.newer_than_app', { params: { appVersion: backup.appVersion } });
  }
  deps.disk.assertWritable();
  deps.backups.create('pre-restore');
  await fault('replace.afterStaging');
  stageNext(deps.layout, backup.path);
  try {
    sealNext(deps.layout, deps, {
      source: 'restore',
      instanceId: deps.instanceId(),
      sanitizers: deps.sanitizers(),
      devicesRevoked: 0,
    });
  } catch (error) {
    rmSync(deps.layout.next, { force: true });
    throw error;
  }
  await fault('replace.afterSealing');
  writeMarker(deps.layout, { op: 'swap' });
  await fault('replace.afterRename');
  deps.restart.request('restore');
}
