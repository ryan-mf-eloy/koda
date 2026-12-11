import type { Agents } from '../../agents';
import type { ConversationsModule } from '../../engine';
import {
  NO_ACTIVE_RUNS,
  createGitConfig,
  createSettings,
  localBuildInfo,
  withFullName,
  type SettingsService,
} from '../../settings';
import { noHostBridge } from '../port-defaults';
import type { Late } from './late';
import type { Kernel } from './types';

/**
 * Step 3 of the M1 breakdown §2.5 (L26): settings, profile and first run. Agents and
 * conversations are built after it and read at call time; runs are M3 (`NO_ACTIVE_RUNS`).
 */
export function buildSettings(
  k: Kernel,
  agents: Late<Agents>,
  engine: Late<ConversationsModule>,
): SettingsService {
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
    agents: {
      workspaceLead: () => Promise.resolve(agents.get().directory.lead()),
      firstAgent: () => Promise.resolve(agents.get().directory.firstCreated()),
      outputFolders: () => Promise.resolve(agents.get().directory.outputFolders()),
    },
    conversations: {
      openDm: (agentId) =>
        Promise.resolve({ id: engine.get().service.openDm(agentId).conversation.id }),
    },
    // L06 runs arrive in M3: no run is ever active before then.
    activeRuns: NO_ACTIVE_RUNS,
  });
  // L30 §5.10.1: with a host, the UI-phase settings are read from main and imported once.
  if (ports.hostBridge) void settings.importLegacyFromHost();
  return settings;
}
