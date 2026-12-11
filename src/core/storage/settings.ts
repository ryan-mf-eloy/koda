import { sep } from 'node:path';
import { resolveDefault } from '@koda/contracts/settings';
import type { SettingsRepository } from '../db';
import type { StorageSettings } from './ports';

/**
 * The L26 keys storage reads, from the workspace settings rows with their registry defaults:
 * `backup.auto` (true), `backup.keep` (7, 1–30) and `workspaceFolder` (`~/Koda`).
 */
export function storageSettings(
  repo: Pick<SettingsRepository, 'get'>,
  homeDir: () => Promise<string>,
): StorageSettings {
  return {
    backupAuto() {
      const value = repo.get('backup.auto');
      return typeof value === 'boolean' ? value : true;
    },
    backupKeep() {
      const value = repo.get('backup.keep');
      return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 30
        ? value
        : 7;
    },
    async workspaceFolder() {
      const value = repo.get('workspaceFolder');
      if (typeof value === 'string' && value.length > 0) return value;
      return resolveDefault('workspaceFolder', {
        homeDir: await homeDir(),
        pathSeparator: sep === '\\' ? '\\' : '/',
        systemLanguages: [],
        osReducedMotion: false,
        firstRunLocale: 'en',
        locale: 'en',
      });
    },
  };
}
