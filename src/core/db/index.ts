/** Storage (L02): the writer connection, migrations, change feed, settings and the data-dir lock. */
export { openDb, type OpenDbOptions } from './sqlite';
export { acquireDataDirLock, type DataDirLock, type LockInfo } from './lock';
export {
  defaultFreeDiskBytes,
  migrationChecksum,
  runMigrations,
  type MigrateOptions,
  type MigrateResult,
} from './migrate';
export { MIGRATIONS, type Migration } from './migrations';
export { createChangeFeed, type ChangeFeedOptions } from './change-feed';
export { createSettingsRepository } from './settings';
export { createKernelMeta } from './kernel-meta';
export { createEventStore } from './events';
export type * from './ports';
