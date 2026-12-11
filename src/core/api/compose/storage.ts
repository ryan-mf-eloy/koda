import { randomBytes, randomInt } from 'node:crypto';
import { MIGRATIONS, defaultFreeDiskBytes } from '../../db';
import { createStorage, storageSettings, type Storage } from '../../storage';
import { noHostBridge } from '../port-defaults';
import type { Kernel } from './types';

/** Step 7 of the M1 breakdown §2.5 (L02 M1): jobs, blobs, backups, export/import and wipe. */
export function buildStorage(k: Kernel): Storage {
  const { ports, overrides, opened } = k;
  const storageOverrides = overrides.storage ?? {};
  const storage = createStorage({
    db: k.db,
    feed: k.feed,
    meta: k.meta,
    events: k.events,
    clock: k.clock,
    ids: k.ids,
    logger: k.logger,
    random: () => randomInt(0x100000000) / 0x100000000,
    randomToken: () => randomBytes(16).toString('base64url'),
    dataDir: opened.layout.root,
    appVersion: opened.appVersion,
    migrations: ports.migrations ?? MIGRATIONS,
    freeDiskBytes: ports.freeDiskBytes ?? defaultFreeDiskBytes,
    bridge: ports.hostBridge ?? noHostBridge,
    settings: storageSettings(k.settings, async () => (await ports.osUser.info()).homeDir),
    restart: storageOverrides.restart ?? {
      request: (reason) => k.logger.warn('core restart requested', { reason }),
    },
    ...storageOverrides,
  });
  storage.boot({
    wiped: opened.wiped,
    uncleanShutdown: k.facts.previousShutdown === 'running',
    safeMode: k.config.safeMode,
  });
  storage.start({ safeMode: k.config.safeMode });
  k.bus.on('core.stopping', () => storage.stop());
  return storage;
}
