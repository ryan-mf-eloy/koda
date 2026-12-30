import { KodaError } from '../kernel';
import { Search, entryTokens, truncate } from './recall';
import { fromSnapshot, type LocalQuery, type Snapshot } from './snapshot';
import type { MemoryDeps } from './ports';

type Host = Pick<MemoryDeps, 'estimateTokens'> & {
  agentId: string;
  local?: LocalQuery;
};
/** What a run on a host reads of the memories that came with it (L11 §5.12). Writes go home (L24b §5.19). */
export function hostMemory(d: Host) {
  return {
    async search(input: unknown, copy?: Snapshot) {
      if (!copy || copy.agentId !== d.agentId) throw new KodaError('host.home_unreachable');
      const { query, limit, scope, kind } = Search.parse(input);
      const items =
        scope === 'workspace'
          ? []
          : await fromSnapshot(
              copy,
              { agentId: d.agentId, mode: 'search', query, limit, ...(kind ? { kind } : {}) },
              d.local,
            );
      return { items };
    },
    async recall(query: string, copy?: Snapshot) {
      if (!copy || !query.trim()) return [];
      const result = await fromSnapshot(
        copy,
        { agentId: d.agentId, mode: 'auto', query: truncate(d, query), limit: 5 },
        d.local,
      );
      let remaining = 1000;
      return result.filter((entry) => {
        const tokens = entryTokens(d, entry);
        if (tokens > remaining) return false;
        remaining -= tokens;
        return true;
      });
    },
  };
}
