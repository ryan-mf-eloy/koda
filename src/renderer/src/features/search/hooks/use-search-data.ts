import {
  loadAgentViews,
  loadConversationViews,
  loadProviderViews,
  services,
  useResource,
} from '@/services';
import type { SearchData } from '../lib/build-index';

/**
 * A legacy list, or nothing when its module is not served yet (desktop before its milestone,
 * L30 §5.3): quick search still works with what is there instead of failing as a whole.
 */
function orEmpty<T>(load: Promise<T[]>): Promise<T[]> {
  return load.catch(() => []);
}

async function loadSearchData(): Promise<SearchData> {
  const [agents, conversations, tasks, automations, repos, providers, inbox] = await Promise.all([
    orEmpty(loadAgentViews()),
    orEmpty(loadConversationViews()),
    orEmpty(services.tasks.list()),
    orEmpty(services.automations.list()),
    orEmpty(services.code.repos()),
    orEmpty(loadProviderViews()),
    orEmpty(services.inbox.list()),
  ]);
  const pullRequests = (
    await Promise.all(repos.map((repo) => orEmpty(services.code.pullRequests(repo.id))))
  ).flat();
  return { agents, conversations, tasks, automations, repos, pullRequests, providers, inbox };
}

/**
 * Everything quick search ranks locally (commands, settings and the modules not served by
 * `search.query` yet). Agents and conversations for a typed query come from `search.query`
 * (`useCoreSearch`). The palette mounts on open, so this reloads each time.
 */
export function useSearchData() {
  return useResource(() => loadSearchData(), []);
}
