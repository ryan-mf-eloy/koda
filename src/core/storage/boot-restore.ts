import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { RESTORE_REQUEST_FILE, RestoreRequestSchema } from '@koda/contracts/restore-request';
import { backupCopy } from '../db';
import type { Clock, IdGenerator, Logger } from '../kernel';
import { stampOf, scanBackups } from './backups';
import { fsyncDir } from './blob-files';
import type { StorageLayout } from './layout';
import { stageNext, writeMarker } from './replace';
import { sealNext, type SealOptions } from './seal';

const UNDO_KINDS = new Set(['pre-restore', 'pre-import', 'rolled-back']);

/**
 * "Restore backup" from main's failed-start dialog (L01 §4.1, §6). Runs at boot before
 * `applyPendingReplacement`, while no database is open: with a valid request file, the current
 * database files are kept as `backups/manual/pre-restore-<ts>.db` (a file copy: the database may
 * be the reason the Core failed), the newest backup (undo copies aside) whose head this binary knows is staged as
 * `koda.db.next`. The caller seals it and commits the marker before opening the database.
 * Consuming the request first prevents a backup that fails too from starting a loop.
 */
export function stageRestoreRequest(
  layout: StorageLayout,
  deps: { clock: Clock; ids: IdGenerator; logger: Logger; isKnownHead: (head: string) => boolean },
) {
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
  if (existsSync(layout.replaceMarker)) {
    deps.logger.warn('restore request ignored', { reason: 'committed replacement pending' });
    return undefined;
  }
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
  const instanceId = readAvailable(layout.db, readInstanceId);
  keepCurrent(layout, deps.clock.now());
  stageNext(layout, backup.path);
  deps.logger.info('restore request staged', { kind: backup.kind, schemaHead: backup.schemaHead });
  return {
    instanceId: instanceId ?? readAvailable(layout.next, readInstanceId) ?? deps.ids.ulid(),
    readCurrent: <T>(fn: (conn: Database.Database) => T) => readAvailable(layout.db, fn),
  };
}

/** No host bridge on a synchronous headless boot. The anchor and rows commit together. */
export function sealLocalRestore(
  layout: StorageLayout,
  deps: { clock: Clock; ids: IdGenerator },
  options: SealOptions,
): void {
  try {
    sealNext(layout, deps, options);
    writeMarker(layout, { op: 'swap' });
  } finally {
    if (!existsSync(layout.replaceMarker)) rmSync(layout.next, { force: true });
  }
}

/** Only an unreadable database requires a forensic copy including its WAL. */
function keepCurrent(layout: StorageLayout, now: number): void {
  if (!existsSync(layout.db)) return;
  mkdirSync(layout.manual, { recursive: true, mode: 0o700 });
  const target = join(layout.manual, `pre-restore-${stampOf(now)}.db`);
  const readable = readAvailable(
    layout.db,
    (conn) => conn.pragma('quick_check', { simple: true }) === 'ok',
  );
  if (readable) {
    const conn = new Database(layout.db, { readonly: true, fileMustExist: true });
    try {
      conn.pragma('trusted_schema=OFF');
      backupCopy(conn, target);
    } finally {
      conn.close();
    }
    fsyncDir(layout.manual);
    return;
  }
  copyFileSync(layout.db, target);
  if (existsSync(`${layout.db}-wal`)) copyFileSync(`${layout.db}-wal`, `${target}-wal`);
  fsyncDir(layout.manual);
}

/** A failed-start restore can have an unreadable or older current database. */
function readAvailable<T>(path: string, read: (conn: Database.Database) => T): T | undefined {
  if (!existsSync(path)) return undefined;
  let conn: Database.Database | undefined;
  try {
    conn = new Database(path, { readonly: true, fileMustExist: true });
    conn.pragma('trusted_schema = OFF');
    return read(conn);
  } catch {
    return undefined;
  } finally {
    conn?.close();
  }
}

function readInstanceId(conn: Database.Database): string | undefined {
  const raw = conn.prepare("select value from kernel_meta where key = 'instance.id'").pluck().get();
  const value: unknown = typeof raw === 'string' ? JSON.parse(raw) : undefined;
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}
