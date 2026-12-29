import { join } from 'node:path';
import Database from 'better-sqlite3';
import { ImportReportSchema, type ImportReport } from '@koda/contracts/entities/storage';
import type { ChangeFeed, KernelMeta } from '../db';
import { KodaError } from '../kernel';
import { inspectArchive } from './archive-inspect';
import type { BackupFile, Backups } from './backups';
import type { ArchiveRegistry, ImportDeps } from './imports';
import { appStorageStats, storageStats } from './stats';
import type { StorageLayout } from './layout';
import type { DeviceSeal, PathGrants, StorageBridge, StorageService } from './ports';
import type { Jobs, DiskMonitor, AgentAccounting } from './ports';
import { runRestore } from './restore';
import type { KnownSchemas } from './schema-hash';
import { watchJob } from './watch';
import { runWipe, type WipeDeps } from './wipe';
import { checkDestination } from './export';

export interface ServiceDeps {
  layout: StorageLayout;
  accounting: Pick<AgentAccounting, 'recount' | 'clearCache'>;
  outputDirs: () => string[];
  db: Parameters<typeof storageStats>[0]['db'];
  feed: ChangeFeed;
  meta: KernelMeta;
  jobs: Jobs;
  poke: () => void;
  disk: DiskMonitor;
  backups: Backups;
  registry: ArchiveRegistry;
  schemas: KnownSchemas;
  bridge: StorageBridge;
  paths: PathGrants | undefined;
  importDeps: ImportDeps;
  wipeDeps: WipeDeps;
  devices?: DeviceSeal | undefined;
  /** `storage.export` jobs enqueued here from a redeemed grant (`handlers.ts`). */
  exportGrants: Set<string>;
  /** Last measured `<workspace>/agents` path (stats are synchronous). */
  workspaceAgentsDirSync: () => string;
}

/** Native confirmation through main (L03 §3); No fails `rpc.cancelled`. */
async function confirm(
  bridge: StorageBridge,
  action: string,
  params?: Record<string, number>,
  detailKey = `storage.confirm.${action}.detail`,
) {
  const { confirmed } = await bridge.call('os.confirm', {
    titleKey: `storage.confirm.${action}.title`,
    detailKey,
    ...(params ? { params } : {}),
  });
  if (!confirmed) throw new KodaError('rpc.cancelled', { detail: action });
}

/** L02 §4.4 step 7: how many devices the person will have to pair again. */
async function confirmRestore(deps: ServiceDeps, backup: BackupFile) {
  const next = new Database(backup.path, { readonly: true, fileMustExist: true });
  let count: number;
  try {
    next.pragma('trusted_schema = OFF');
    count = deps.devices?.countRestore(deps.db.conn, next) ?? 0;
  } finally {
    next.close();
  }
  if (count === 0) return confirm(deps.bridge, 'restore', { devices: 0 });
  const key = count === 1 ? 'remote.restore_revokes_one' : 'remote.restore_revokes_other';
  return confirm(deps.bridge, 'restore', { count }, key);
}

function redeem(paths: PathGrants | undefined, token: string, clientId: string) {
  if (!paths) throw new KodaError('path.grant_invalid', { detail: 'no path grants' });
  return paths.redeem(token, clientId);
}

async function pickExportDestination(
  { paths, bridge }: ServiceDeps,
  clientId: string,
): Promise<string> {
  if (!paths?.grant) throw new KodaError('core.no_host');
  const { path } = await bridge.call('os.pickSave', {
    defaultName: 'koda-export.zip',
    extensions: ['zip'],
  });
  if (path === null) throw new KodaError('rpc.cancelled');
  const [grant] = paths.grant([{ path, kind: 'file' }], clientId);
  if (!grant) throw new KodaError('path.grant_invalid');
  return grant;
}

/** The `storage.*` / `jobs.watch` / `app.storageStats` facade (L02 §3). */
export function createStorageService(deps: ServiceDeps): StorageService {
  const { layout, jobs, disk, backups, registry, bridge } = deps;
  const enqueue = (kind: string, payload: Record<string, string | boolean> = {}) => {
    const { id } = jobs.enqueue({ kind, payload });
    deps.poke();
    return { jobId: id };
  };
  const stats = () =>
    storageStats({
      db: deps.db,
      mcpRoot: deps.wipeDeps.mcpRoot,
      layout,
      disk,
      workspaceAgentsDir: deps.workspaceAgentsDirSync(),
      outputDirs: deps.outputDirs(),
    });

  return {
    stats,
    appStorageStats: () => appStorageStats(stats(), layout),
    listBackups: () => ({
      items: backups.list().map(({ id, kind, bytes, schemaHead, appVersion, createdAt }) => ({
        id,
        kind,
        bytes,
        schemaHead,
        appVersion,
        createdAt,
      })),
    }),
    lastImportReport(): ImportReport | null {
      const parsed = ImportReportSchema.safeParse(deps.meta.get('import.lastReport'));
      return parsed.success ? parsed.data : null;
    },
    backup() {
      disk.assertWritable();
      return enqueue('storage.backup', { kind: 'manual' });
    },
    async restore(backupId) {
      const backup: BackupFile | undefined = backups.find(backupId);
      if (!backup) throw new KodaError('rpc.not_found', { detail: 'backup' });
      if (!deps.schemas.isKnown(backup.schemaHead)) {
        throw new KodaError('db.newer_than_app', { params: { appVersion: backup.appVersion } });
      }
      const { guard } = deps.importDeps;
      guard.check('restore');
      await confirmRestore(deps, backup);
      await guard.run('restore', () =>
        runRestore(
          {
            ...deps.importDeps,
            schemas: deps.schemas,
            devices: deps.devices && { seal: deps.devices, current: deps.db.conn },
          },
          backup,
        ),
      );
      return { ok: true };
    },
    async deleteBackup(id) {
      if (!backups.find(id)) throw new KodaError('rpc.not_found', { detail: 'backup' });
      await confirm(bridge, 'delete_backup');
      return { ok: true, ...backups.remove(id) };
    },
    async exportData({ destination, includeWorkspaceFiles, clientId }) {
      const token =
        typeof destination === 'string' ? destination : await pickExportDestination(deps, clientId);
      const grant = redeem(deps.paths, token, clientId);
      if (grant.kind !== 'file') throw new KodaError('storage.invalid_destination');
      checkDestination(layout.root, grant.path);
      await confirm(bridge, 'export');
      disk.assertWritable();
      const { id } = jobs.enqueue({
        kind: 'storage.export',
        payload: { dest: grant.path, includeWorkspaceFiles },
      });
      deps.exportGrants.add(id);
      deps.poke();
      return { jobId: id };
    },
    async inspectImport({ archive, clientId }) {
      const grant = redeem(deps.paths, archive, clientId);
      if (grant.kind !== 'file') throw new KodaError('export.invalid_archive');
      const dir = join(layout.tmp, `inspect-${deps.importDeps.ids.ulid()}`);
      const inspected = await inspectArchive({
        zipPath: grant.path,
        dir,
        freeBytes: disk.freeBytes(),
        schemas: deps.schemas,
      });
      const archiveId = registry.add(inspected, clientId);
      return { archiveId, ...inspected.result };
    },
    async importData({ archiveId, clientId }) {
      registry.get(archiveId, clientId);
      deps.importDeps.guard.check('import');
      await confirm(bridge, 'import');
      disk.assertWritable();
      return enqueue('storage.import', { archiveId, clientId });
    },
    async wipe({ alsoWorkspaceFiles }) {
      await confirm(bridge, 'wipe');
      return { results: await runWipe(deps.wipeDeps, { alsoWorkspaceFiles }) };
    },
    checkIntegrity: (full) => enqueue('storage.checkIntegrity', { full }),
    rebuildProjections: (which) =>
      enqueue('storage.rebuildProjections', { which: which.join(',') }),
    clearCache: deps.accounting.clearCache,
    recount: deps.accounting.recount,
    watchJob: (jobId, signal) => watchJob(jobs, jobId, signal),
    changeSeq: () => deps.feed.head(),
  };
}
