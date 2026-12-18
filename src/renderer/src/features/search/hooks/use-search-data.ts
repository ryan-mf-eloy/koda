import {
  legacyEntityId,
  readQuery,
  loadAgentViews,
  loadConversationViews,
  loadProviderViews,
  services,
  useResource,
} from '@/services';
import { loadProjects, projectInput } from '@/services/code';
import type { SearchData } from '../lib/build-index';

/**
 * A legacy list, or nothing when its module is not served yet (desktop before its milestone,
 * L30 §5.3): quick search still works with what is there instead of failing as a whole.
 */
function orEmpty<T>(load: Promise<T[]>): Promise<T[]> {
  return load.catch(() => []);
}

// Recent and empty-query results may use the local review cache. Opening search must never poll a forge.
async function cachedPulls(id: string) {
  const input = { ...projectInput(id), state: 'all', cacheOnly: true } as const;
  const items: SearchData['pullRequests'] = [];
  const seen = new Set<string>();
  let page = await readQuery('code.listPulls', input);
  for (;;) {
    items.push(...page.items.map((pull) => ({ ...pull, repoId: legacyEntityId(pull.repoId) })));
    if (!page.nextCursor || seen.has(page.nextCursor)) return items;
    seen.add(page.nextCursor);
    page = await readQuery('code.listPulls', { ...input, cursor: page.nextCursor });
  }
}

async function loadSearchData(): Promise<SearchData> {
  const [agents, conversations, tasks, automations, repos, providers, inbox] = await Promise.all([
    orEmpty(loadAgentViews()),
    orEmpty(loadConversationViews()),
    orEmpty(services.tasks.list()),
    orEmpty(services.automations.list()),
    orEmpty(loadProjects()),
    orEmpty(loadProviderViews()),
    orEmpty(services.inbox.list()),
  ]);
  const pullRequests: SearchData['pullRequests'] = [];
  const candidates = repos.filter((repo) => repo.trust === 'trusted' && repo.host !== 'local');
  for (let i = 0; i < candidates.length; i += 4) {
    const batch = candidates.slice(i, i + 4);
    const pages = await Promise.all(batch.map((repo) => orEmpty(cachedPulls(repo.id))));
    pullRequests.push(...pages.flat());
  }
  return { agents, conversations, tasks, automations, repos, pullRequests, providers, inbox };
}

/**
 * Everything quick search ranks locally (commands, settings and the modules not served by
 * `search.query` yet). Projects, pulls, agents and conversations for a typed query come from `search.query`
 * (`useCoreSearch`). The palette mounts on open, so this reloads each time.
 */
export function useSearchData() {
  return useResource(() => loadSearchData(), []);
}
