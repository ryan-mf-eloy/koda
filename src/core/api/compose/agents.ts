import {
  createAgents,
  noConversations,
  noGrants,
  noRuns,
  noSkills,
  noTrustedFolders,
  nodeAgentFs,
  settingsOverDb,
  unknownModels,
  type Agents,
} from '../../agents';
import type { Kernel } from './types';

/** Step 4 of the M1 breakdown §2.5 (L10): agents, templates, drafts and the starter team. */
export function buildAgents(k: Kernel): Agents {
  const { ports } = k;
  const agents = createAgents({
    db: k.db,
    feed: k.feed,
    events: k.events,
    clock: k.clock,
    ids: k.ids,
    logger: k.logger,
    dataDir: k.opened.layout.root,
    fs: nodeAgentFs(() => ports.osUser.info().then((user) => user.homeDir)),
    settings: settingsOverDb({ db: k.db, feed: k.feed, settings: k.settings, clock: k.clock }),
    conversations: noConversations,
    runs: noRuns,
    catalog: unknownModels,
    trust: noTrustedFolders,
    skills: noSkills,
    grants: noGrants,
  });
  agents.recover().catch((error: unknown) => k.logger.error('agents recovery failed', { error }));
  return agents;
}
