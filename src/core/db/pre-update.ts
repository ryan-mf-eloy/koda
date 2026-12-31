import { closeSync, existsSync, fsyncSync, openSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PreUpdateBackupSchema } from '@koda/contracts/restore-request';
import { KodaError } from '../kernel';
import { backupCopy } from './backup-copy';
import type { Db } from './ports';

/** `kernel_meta`: the version that opened this database last. */
export const APP_VERSION_KEY = 'app.version';

/**
 * The version that this database was last open in. Undefined for a new one, and for one that a
 * restore or an import put here: its next migration is no update.
 */
export function versionBefore(
  db: Db,
  applied: readonly { app_version: string }[],
): string | undefined {
  const newest = applied.at(-1)?.app_version;
  if (newest === undefined) return undefined;
  const table = db.conn
    .prepare("select 1 from sqlite_schema where type = 'table' and name = 'kernel_meta'")
    .get();
  const raw: unknown = table
    ? db.conn.prepare('select value from kernel_meta where key = ?').pluck().get(APP_VERSION_KEY)
    : undefined;
  if (typeof raw !== 'string') return newest;
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === 'string' ? value : undefined;
  } catch {
    return newest;
  }
}

/**
 * The file for the copy before an update (L02 §5.8), or undefined when the ordinary copy before a
 * migration is the right one: the same version, a version that has no such name, or an update that
 * was cut between two migrations. That last one has its copy already, from before the first of them.
 */
export function preUpdatePath(args: {
  dir: string;
  from: string | undefined;
  to: string;
  stamp: string;
  applied: readonly { app_version: string }[];
}): string | undefined {
  if (args.from === undefined || args.from === args.to) return undefined;
  if (args.applied.some((row) => row.app_version === args.to)) return undefined;
  const name = `pre-update-${args.from}-${args.stamp}.db`;
  return PreUpdateBackupSchema.safeParse(name).success ? join(args.dir, name) : undefined;
}

const STAMP = '-20260101T000000000Z.db'.length;

/**
 * One copy stays: `keep`, or else the newest. With `onlySame`, only the copies from the version of
 * `keep` go. They are left by attempts that failed, and hold the same data.
 */
export function dropOldPreUpdates(dir: string, keep?: string, onlySame = false): void {
  if (!existsSync(dir)) return;
  const names = readdirSync(dir)
    .filter((name) => PreUpdateBackupSchema.safeParse(name).success)
    .sort((a, b) => a.slice(-STAMP).localeCompare(b.slice(-STAMP)));
  const stays = keep ?? names.at(-1);
  for (const name of names) {
    if (name === stays) continue;
    if (onlySame && name.slice(0, -STAMP) !== stays?.slice(0, -STAMP)) continue;
    rmSync(join(dir, name), { force: true });
  }
}

function sync(path: string): void {
  // A folder cannot be opened for this on Windows.
  if (process.platform === 'win32' && statSync(path).isDirectory()) return;
  const fd = openSync(path, process.platform === 'win32' ? 'r+' : 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** A copy that is on the disk when this returns: what comes next changes the original. */
export function durableCopy(db: Db, path: string): void {
  try {
    backupCopy(db.conn, path);
    sync(path);
    sync(dirname(path));
  } catch (error) {
    rmSync(path, { force: true });
    const { code } = error as { code?: unknown };
    if (code === 'SQLITE_FULL' || code === 'ENOSPC') throw new KodaError('storage.disk_full');
    throw error;
  }
}
