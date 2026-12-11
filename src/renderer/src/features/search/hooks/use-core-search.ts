import { useMemo } from 'react';
import type { AvatarAgent } from '@/design-system/mascots';
import { legacyEntityId, legacyRoute, useQuery } from '@/services';
import { coreResultGroups, scopeUsesCore } from '../lib/core-results';
import type { ResultGroup, SearchItem } from '../lib/results';
import type { Scope } from '../lib/scope';

/** Characters `search.query` accepts (L25 §3.1). */
const MAX_QUERY = 200;

/**
 * Agents and conversations for a typed query from `search.query` (L30 §5.9 row 20). Returns
 * `undefined` while there is no answer to show (empty query, a scope the Core does not answer,
 * the procedure unavailable, loading or failing): the palette then shows its local groups.
 */
export function useCoreSearch(
  query: string,
  scope: Scope | null,
  local: SearchItem[],
  agents: ReadonlyMap<string, AvatarAgent>,
): ResultGroup[] | undefined {
  const q = query.trim().slice(0, MAX_QUERY);
  const enabled = q.length > 0 && scopeUsesCore(scope);
  const input = scope ? { q, scope: scope as 'agents' | 'conversations' | 'channels' } : { q };
  const result = useQuery('search.query', input, { enabled });
  const data = enabled && result.status === 'ready' ? result.data : undefined;

  return useMemo(() => {
    if (!data) return undefined;
    const byId = new Map(local.map((item) => [item.id, item]));
    return coreResultGroups(data.groups, {
      local: byId,
      agents,
      entityId: legacyEntityId,
      route: legacyRoute,
    });
  }, [data, local, agents]);
}
