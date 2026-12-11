import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { AppStorageStats, StorageStats } from '@koda/contracts/entities/storage';
import type { Db } from '../db';
import type { StorageLayout } from './layout';
import type { DiskMonitor } from './ports';

/** Bytes of a file or a directory tree (symlinks not followed); 0 when absent. */
export function sizeOf(path: string): number {
  if (!existsSync(path)) return 0;
  const stat = lstatSync(path);
  if (!stat.isDirectory()) return stat.isFile() ? stat.size : 0;
  let total = 0;
  for (const name of readdirSync(path)) total += sizeOf(join(path, name));
  return total;
}

/**
 * `storage.stats` (L02 §3, §5.12), measured on the Core thread (no read workers in M1).
 * `mcpBytes` and `runtimeBytes` are `null` until M5. `freeDiskBytes` is 0 when the volume cannot
 * be measured (the contract field is not nullable; reported as a contract change).
 */
export function storageStats(deps: {
  db: Db;
  layout: StorageLayout;
  disk: DiskMonitor;
  workspaceAgentsDir: string;
}): StorageStats {
  const { layout } = deps;
  const blobsBytes = sizeOf(layout.blobs);
  const cacheBytes = sizeOf(layout.cache);
  const browserProfilesBytes = sizeOf(join(layout.root, 'browser-profiles'));
  const free = deps.disk.freeBytes();
  return {
    dataDir: layout.root,
    dbBytes: sizeOf(layout.db),
    walBytes: sizeOf(`${layout.db}-wal`),
    blobsBytes,
    blobCount: deps.db.conn.prepare('select count(*) from blobs').pluck().get() as number,
    backupsBytes: sizeOf(layout.backups),
    logsBytes: sizeOf(layout.logs),
    cacheBytes,
    browserProfilesBytes,
    mcpBytes: null,
    runtimeBytes: null,
    workspaceBytes:
      blobsBytes + cacheBytes + browserProfilesBytes + sizeOf(deps.workspaceAgentsDir),
    freeDiskBytes: Math.max(0, Math.trunc(free ?? 0)),
    diskState: deps.disk.state(),
  };
}

/** L26 `app.storageStats`: the data folder's size for Settings → Privacy & data. */
export function appStorageStats(stats: StorageStats, layout: StorageLayout): AppStorageStats {
  return {
    dataDir: stats.dataDir,
    totalBytes: sizeOf(layout.root),
    dbBytes: stats.dbBytes + stats.walBytes + sizeOf(`${layout.db}-shm`),
    blobBytes: stats.blobsBytes,
    browserProfilesBytes: stats.browserProfilesBytes,
  };
}
