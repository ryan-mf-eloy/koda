import {
  createAgents,
  noGrants,
  noRuns,
  noSkills,
  nodeAgentFs,
  settingsOverDb,
  unknownModels,
  type Agents,
  type ModelCatalog,
} from '../../agents';
import type { ConversationsModule } from '../../engine';
import type { Secrets } from '../../secrets';
import type { SettingsService } from '../../settings';
import type { Late } from './late';
import type { Kernel } from './types';

/**
 * Step 4 of the M1 breakdown §2.5 (L10): agents, templates, drafts and the starter team. Its
 * later-milestone ports stay their honest defaults: runs (M3), skills (M4) and integration grants
 * (M5). The model catalogue is model-policy's (M2), or `unknownModels` while it has no directory.
 */
export function buildAgents(
  k: Kernel,
  deps: {
    secrets: Secrets;
    settings: SettingsService;
    engine: Late<ConversationsModule>;
    /** M2 step 6: model-policy's catalogue; absent until providers is composed. */
    catalog: ModelCatalog | undefined;
  },
): Agents {
  const { ports } = k;
  const { engine } = deps;
  const agents = createAgents({
    db: k.db,
    feed: k.feed,
    events: k.events,
    clock: k.clock,
    ids: k.ids,
    logger: k.logger,
    dataDir: k.opened.layout.root,
    fs: nodeAgentFs(() => ports.osUser.info().then((user) => user.homeDir), ports.runtime.platform),
    // Sync reads stay on the settings table (registry-validated); `agentLocale` goes through L26
    // (its default is the pinned first-run locale) and the lead through L26's setter inside the
    // agents transaction (§5.11).
    settings: {
      ...settingsOverDb({
        db: k.db,
        feed: k.feed,
        settings: k.settings,
        clock: k.clock,
        agentLocale: () => deps.settings.settings.get('agentLocale'),
      }),
      setLeadAgentId: (tx, agentId, principal) =>
        deps.settings.setLeadAgentId(tx, agentId, principal),
    },
    conversations: {
      openDm: (agentId, principal) => ({
        conversationId: engine.get().service.openDm(agentId, undefined, principal).conversation.id,
      }),
      deleteDms: (agentId) => {
        engine.get().service.deleteDms(agentId);
      },
    },
    runs: noRuns, // M3
    catalog: deps.catalog ?? unknownModels,
    trust: deps.secrets.folders,
    skills: noSkills, // M4
    grants: noGrants, // M5
  });
  // Boot recovery (delete cascades, template purge, missing output folders) does not run in safe
  // mode (L01 §5.3): a cascade that crashed the Core is not replayed until a normal start.
  if (!k.config.safeMode) {
    agents.recover().catch((error: unknown) => k.logger.error('agents recovery failed', { error }));
  }
  return agents;
}
