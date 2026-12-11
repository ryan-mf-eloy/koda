import {
  NO_ACTIVE_RUNS,
  NO_AGENTS,
  NO_CONVERSATIONS,
  createGitConfig,
  createSettings,
  localBuildInfo,
  withFullName,
  type SettingsService,
} from '../../settings';
import { noHostBridge } from '../port-defaults';
import type { Kernel } from './types';

/** Step 3 of the M1 breakdown §2.5 (L26): settings, profile and first run. */
export function buildSettings(k: Kernel): SettingsService {
  const { ports, opened } = k;
  const platform = ports.runtime.platform;
  const { layout } = opened;
  const settings = createSettings({
    db: k.db,
    feed: k.feed,
    meta: k.meta,
    clock: k.clock,
    logger: k.logger,
    emit: (name, payload) => k.bus.emit(name, payload),
    host: ports.hostBridge ?? noHostBridge,
    osUser: withFullName(ports.osUser, platform),
    gitConfig: ports.gitConfig ?? createGitConfig({ osUser: ports.osUser, platform }),
    platform,
    folders: { dataDir: layout.root, logsDir: layout.logs, crashDir: layout.crash },
    build: localBuildInfo({
      ...ports.runtime,
      version: opened.appVersion,
      schemaHead: opened.schemaHead,
    }),
    // TODO(coordinator): the agents (P4) and conversations (P6) ports, runs at M3.
    agents: NO_AGENTS,
    conversations: NO_CONVERSATIONS,
    activeRuns: NO_ACTIVE_RUNS,
  });
  // L30 §5.10.1: with a host, the UI-phase settings are read from main and imported once.
  if (ports.hostBridge) void settings.importLegacyFromHost();
  return settings;
}
