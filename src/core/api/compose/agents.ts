import {
  createAgents,
  noGrants,
  noRuns,
  type AgentsDeps,
  nodeAgentFs,
  settingsOverDb,
  unknownModels,
  type AgentBudgets,
  type AgentCoveredWrites,
  type AgentLiveFactsPort,
  type Agents,
  type ModelCatalog,
  type RunControl,
} from '../../agents';
import type { ConversationsModule } from '../../engine';
import type { Secrets } from '../../secrets';
import type { SettingsService } from '../../settings';
import type { Late } from './late';
import type { Kernel } from './types';

/**
 * Step 4 of the M1 breakdown §2.5 (L10): agents, templates, drafts and the starter team. Integration grants arrive at M5. The model catalogue is model-policy's (M2), or `unknownModels` while it has no directory.
 */
export function buildAgents(
  k: Kernel,
  deps: {
    owners: Required<
      Pick<AgentsDeps, 'skills' | 'memory' | 'accounting' | 'artifacts' | 'knowledge'>
    >;
    secrets: Secrets;
    settings: SettingsService;
    engine: Late<ConversationsModule>;
    /** M2 step 6: model-policy's catalogue; absent until providers is composed. */
    catalog: ModelCatalog | undefined;
    /** M3: S's run control (late) and M's covered writes of `perm_mac`. */
    budgets: AgentBudgets;
    runs?: RunControl;
    covered?: AgentCoveredWrites;
    /** M3 step 10 (L): the agent's live facts for the views (late: built after agents). */
    live?: AgentLiveFactsPort;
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
    runs: deps.runs ?? noRuns,
    budgets: deps.budgets,
    catalog: deps.catalog ?? unknownModels,
    trust: deps.secrets.folders,
    ...deps.owners,
    grants: noGrants, // M5
    ...(deps.covered ? { covered: deps.covered } : {}),
    ...(deps.live ? { live: deps.live } : {}),
  });
  return agents;
}

/**
 * Boot recovery (delete cascades, template purge, missing output folders), once S's run control
 * is wired (a cascade cancels the agent's runs). Not in safe mode (L01 §5.3): a cascade that
 * crashed the Core is not replayed until a normal start.
 */
export function recoverAgents(k: Kernel, agents: Agents): void {
  if (k.config.safeMode) return;
  agents.recover().catch((error: unknown) => k.logger.error('agents recovery failed', { error }));
}
