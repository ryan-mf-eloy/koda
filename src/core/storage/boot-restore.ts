import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { RESTORE_REQUEST_FILE, RestoreRequestSchema } from '@koda/contracts/restore-request';
import type { Clock, IdGenerator, Logger } from '../kernel';
import { stampOf, scanBackups, type BackupFile } from './backups';
import { fsyncDir } from './blob-files';
import type { StorageLayout } from './layout';
import { stageNext, writeMarker } from './replace';
import { sealNext } from './seal';

const UNDO_KINDS = new Set(['pre-restore', 'pre-import', 'rolled-back']);

/**
 * "Restore backup" from main's failed-start dialog (L01 §4.1, §6). Runs at boot before
 * `applyPendingReplacement`, while no database is open: with a valid request file, the current
 * database files are kept as `backups/manual/pre-restore-<ts>.db` (a file copy: the database may
 * be the reason the Core failed), the newest backup (undo copies aside) whose head this binary knows is staged as
 * `koda.db.next`, sealed (L02 §4.4, foreign branch as M1's `storage.restore`) and committed with
 * the replace marker, which `applyPendingReplacement` then completes. The request is deleted in
 * every case, so a backup that fails too never loops. Returns the backup restored, if any.
 */
export function applyRestoreRequest(
  layout: StorageLayout,
  deps: { clock: Clock; ids: IdGenerator; logger: Logger; isKnownHead: (head: string) => boolean },
): BackupFile | undefined {
  const file = join(layout.root, RESTORE_REQUEST_FILE);
  if (!existsSync(file)) return undefined;
  let valid: boolean;
  try {
    valid = RestoreRequestSchema.safeParse(JSON.parse(readFileSync(file, 'utf8'))).success;
  } catch {
    valid = false;
  }
  rmSync(file, { force: true });
  fsyncDir(layout.root);
  if (!valid) {
    deps.logger.warn('restore request ignored', { reason: 'invalid' });
    return undefined;
  }
  // Undo copies (`pre-restore`, `pre-import`) hold the data being replaced: never "the latest".
  const backup = scanBackups(layout).find(
    (candidate) => !UNDO_KINDS.has(candidate.kind) && deps.isKnownHead(candidate.schemaHead),
  );
  if (!backup) {
    deps.logger.warn('restore request ignored', { reason: 'no usable backup' });
    return undefined;
  }
  const instanceId = readInstanceId(layout.db);
  keepCurrent(layout, deps.clock.now());
  stageNext(layout, backup.path);
  try {
    sealNext(layout, deps, {
      source: 'restore',
      instanceId: instanceId ?? readInstanceId(layout.next) ?? deps.ids.ulid(),
      sanitizers: [],
      devicesRevoked: 0,
    });
  } catch (error) {
    rmSync(layout.next, { force: true });
    throw error;
  }
  writeMarker(layout, { op: 'swap' });
  deps.logger.info('restore request staged', { kind: backup.kind, schemaHead: backup.schemaHead });
  return backup;
}

/** The current database's files, copied as they are (`-wal` beside it) into `backups/manual`. */
function keepCurrent(layout: StorageLayout, now: number): void {
  if (!existsSync(layout.db)) return;
  mkdirSync(layout.manual, { recursive: true, mode: 0o700 });
  const target = join(layout.manual, `pre-restore-${stampOf(now)}.db`);
  copyFileSync(layout.db, target);
  if (existsSync(`${layout.db}-wal`)) copyFileSync(`${layout.db}-wal`, `${target}-wal`);
  fsyncDir(layout.manual);
}

/** `instance.id` from a database's `kernel_meta`, or undefined when it cannot be read. */
function readInstanceId(path: string): string | undefined {
  if (!existsSync(path)) return undefined;
  let conn: Database.Database | undefined;
  try {
    conn = new Database(path, { readonly: true, fileMustExist: true });
    const raw = conn
      .prepare("select value from kernel_meta where key = 'instance.id'")
      .pluck()
      .get();
    const value: unknown = typeof raw === 'string' ? JSON.parse(raw) : undefined;
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  } catch {
    return undefined;
  } finally {
    conn?.close();
  }
}
