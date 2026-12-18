import { useMemo } from 'react';
import type { AvatarAgent } from '@/design-system/mascots';
import { legacyEntityId, legacyRoute, useQuery } from '@/services';
import { coreResultGroups, scopeUsesCore } from '../lib/core-results';
import type { ResultGroup, SearchItem } from '../lib/results';
import type { Scope } from '../lib/scope';

/** Characters `search.query` accepts (L25 §3.1). */
const MAX_QUERY = 200;

/** Query the indexed groups without silently ranking a stale local copy on failure. */
export function useCoreSearch(
  query: string,
  scope: Scope | null,
  local: SearchItem[],
  agents: ReadonlyMap<string, AvatarAgent>,
) {
  const q = query.trim().slice(0, MAX_QUERY);
  const enabled = q.length > 0 && scopeUsesCore(scope);
  const input = scope
    ? { q, scope: scope as 'agents' | 'conversations' | 'channels' | 'artifacts' | 'projects' }
    : { q };
  const result = useQuery('search.query', input, { enabled });
  const data = enabled && result.status === 'ready' ? result.data : undefined;

  const groups = useMemo<ResultGroup[] | undefined>(() => {
    if (!enabled || result.status === 'unavailable') return undefined;
    if (!data) return [];
    const byId = new Map(local.map((item) => [item.id, item]));
    return coreResultGroups(data.groups, {
      local: byId,
      agents,
      entityId: legacyEntityId,
      route: legacyRoute,
    });
  }, [enabled, result.status, data, local, agents]);
  return {
    groups,
    loading: enabled && result.status === 'loading',
    failed: enabled && result.status === 'error',
    retry: result.refetch,
  };
}
