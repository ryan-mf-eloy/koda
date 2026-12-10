import { services, useResource } from '@/services';
import type { SearchData } from '../lib/build-index';

async function loadSearchData(): Promise<SearchData> {
  const [agents, conversations, tasks, automations, repos, providers, inbox] = await Promise.all([
    services.agents.list(),
    services.chat.conversations(),
    services.tasks.list(),
    services.automations.list(),
    services.code.repos(),
    services.providers.list(),
    services.inbox.list(),
  ]);
  const pullRequests = (
    await Promise.all(repos.map((repo) => services.code.pullRequests(repo.id)))
  ).flat();
  return { agents, conversations, tasks, automations, repos, pullRequests, providers, inbox };
}

/** Everything quick search can find. The palette mounts on open, so this reloads each time. */
export function useSearchData() {
  return useResource(() => loadSearchData(), []);
}
