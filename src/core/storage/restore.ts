import type Database from 'better-sqlite3';
import { KodaError } from '../kernel';
import type { BackupFile } from './backups';
import type { ImportDeps } from './imports';
import type { DeviceSeal } from './ports';
import { stageNext } from './replace';
import { sealReplacement } from './seal';
import type { KnownSchemas } from './schema-hash';

/**
 * `storage.restore` (L02 §4.4, §5.8) after the native confirm: the current database is kept as
 * `backups/manual/pre-restore-<ts>.db`, the backup is staged as `koda.db.next`, sealed with a new
 * `data.epoch`, and committed; the Core restarts and migrates it if it is older.
 *
 * This path takes the foreign branch until a same-machine restore can verify and re-sign
 * every covered row after native confirmation (L03 AC 39).
 */
export async function runRestore(
  deps: Omit<ImportDeps, 'blobs' | 'workspaceFolder'> & {
    schemas: KnownSchemas;
    devices?: { seal: DeviceSeal; current: Database.Database } | undefined;
  },
  backup: BackupFile,
): Promise<void> {
  const { devices } = deps;
  const fault = async (point: string) => deps.fault?.(point);
  if (!deps.schemas.isKnown(backup.schemaHead)) {
    throw new KodaError('db.newer_than_app', { params: { appVersion: backup.appVersion } });
  }
  deps.disk.assertWritable();
  await deps.backups.create('pre-restore');
  await fault('replace.afterStaging');
  stageNext(deps.layout, backup.path);
  await sealReplacement(deps.layout, deps, {
    source: 'restore',
    instanceId: deps.instanceId(),
    sanitizers: deps.sanitizers(),
    sealDevices:
      devices && ((next, sealing) => devices.seal.sealRestore(devices.current, next, sealing)),
  });
  await fault('replace.afterRename');
  deps.restart.request('restore');
}
