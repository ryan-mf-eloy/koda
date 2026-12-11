import { agentsRoutes, type AgentsFacade } from './routes/agents';
import { conversationsRoutes, type ConversationsFacade } from './routes/conversations';
import { searchRoutes, type SearchFacade } from './routes/search';
import { secretsRoutes, type SecretsFacade } from './routes/secrets';
import { settingsRoutes, type SettingsFacade } from './routes/settings';
import { createImplementer } from './routes/shared';
import { storageRoutes, type StorageFacade } from './routes/storage';
import { systemRoutes, type SystemFacade } from './routes/system';

/** The module facades; a module that has not landed yet is `undefined` and its routes are stubs. */
export interface ModuleFacades {
  secrets: SecretsFacade | undefined;
  storage: StorageFacade | undefined;
  agents: AgentsFacade | undefined;
  settings: SettingsFacade | undefined;
  conversations: ConversationsFacade | undefined;
  search: SearchFacade | undefined;
}

/** What the router needs from the composed Core: one facade per routes file. */
export interface RouterDeps extends ModuleFacades {
  system: SystemFacade;
}

/**
 * Implements the contract by assembling `routes/<module>.ts` (one per work package, M1 breakdown
 * §2.5). Handlers live in the routes files; this file only merges the namespaces two packages
 * share (`onboarding`, `app`).
 */
export function createRouter(deps: RouterDeps) {
  const os = createImplementer();
  const system = systemRoutes(os, deps.system);
  const secrets = secretsRoutes(os, deps.secrets);
  const storage = storageRoutes(os, deps.storage);
  const agents = agentsRoutes(os, deps.agents);
  const settings = settingsRoutes(os, deps.settings);
  const conversations = conversationsRoutes(os, deps.conversations);
  const search = searchRoutes(os, deps.search);
  return os.router({
    ...system,
    ...secrets,
    agents: agents.agents,
    onboarding: { ...settings.onboarding, ...agents.onboarding },
    ...conversations,
    settings: settings.settings,
    profile: settings.profile,
    app: { ...settings.app, ...storage.app },
    ...search,
    storage: storage.storage,
    jobs: storage.jobs,
  });
}

export type KodaRouter = ReturnType<typeof createRouter>;
