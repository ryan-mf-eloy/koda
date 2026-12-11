import { notImplemented, type Implementer } from './shared';

/**
 * Package P3 (L02, M1 part): `storage.*`, `jobs.*`, `app.storageStats`. `undefined` until the
 * storage services land.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- P3 adds the members its handlers call.
export interface StorageFacade {}

export function storageRoutes(os: Implementer, storage: StorageFacade | undefined) {
  void storage; // unused until the stubs below are replaced
  return {
    storage: {
      stats: os.storage.stats.handler(notImplemented('storage.stats')),
      listBackups: os.storage.listBackups.handler(notImplemented('storage.listBackups')),
      backup: os.storage.backup.handler(notImplemented('storage.backup')),
      restore: os.storage.restore.handler(notImplemented('storage.restore')),
      deleteBackup: os.storage.deleteBackup.handler(notImplemented('storage.deleteBackup')),
      export: os.storage.export.handler(notImplemented('storage.export')),
      inspectImport: os.storage.inspectImport.handler(notImplemented('storage.inspectImport')),
      import: os.storage.import.handler(notImplemented('storage.import')),
      importAgents: os.storage.importAgents.handler(notImplemented('storage.importAgents')),
      lastImportReport: os.storage.lastImportReport.handler(
        notImplemented('storage.lastImportReport'),
      ),
      wipe: os.storage.wipe.handler(notImplemented('storage.wipe')),
      checkIntegrity: os.storage.checkIntegrity.handler(notImplemented('storage.checkIntegrity')),
      rebuildProjections: os.storage.rebuildProjections.handler(
        notImplemented('storage.rebuildProjections'),
      ),
      recount: os.storage.recount.handler(notImplemented('storage.recount')),
      clearCache: os.storage.clearCache.handler(notImplemented('storage.clearCache')),
    },
    jobs: {
      watch: os.jobs.watch.handler(notImplemented('jobs.watch')),
    },
    app: {
      storageStats: os.app.storageStats.handler(notImplemented('app.storageStats')),
    },
  };
}
