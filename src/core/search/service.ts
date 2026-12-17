import type { Principal } from '@koda/contracts/principal';
import type { SearchHitKind } from '@koda/contracts/entities/search';
import type { Clock, Logger } from '../kernel';
import { KodaError } from '../kernel';
import type { ChangeFeed, Db, KernelMeta } from '../db';
import { currentDocument } from './documents';
import { createIndexer } from './indexer';
import type { SearchService, SearchSource } from './ports';
import { messageMatches } from './messages';
import { runQuery } from './ranking';

export interface SearchDeps {
  db: Db;
  feed: ChangeFeed;
  meta: KernelMeta;
  clock: Clock;
  logger: Logger;
  visible?(principal: Principal, kind: SearchHitKind, entityId: string): boolean;
  /** Subscribes to the kernel bus `feed.appended`; returns the unsubscribe. */
  onFeedAppended(handler: () => void): () => void;
}

/**
 * The search module (L25 M1): a registry of owners' sources, the feed-following indexer and
 * `search.query`. The query reads the writer connection: M1 has no read workers (L02 §5.3 arrives
 * with them). Agents and conversations since M1, messages since M3.
 */
export function createSearch(deps: SearchDeps): SearchService {
  const sources: SearchSource[] = [];
  const indexer = createIndexer({ ...deps, sources: () => sources });
  let unsubscribe: (() => void) | undefined;

  return {
    register(source) {
      if (unsubscribe) {
        throw new KodaError('core.internal', { detail: 'search source registered after start' });
      }
      const sameTopic = (s: SearchSource) => source.topic !== null && s.topic === source.topic;
      if (sources.some((s) => s.kind === source.kind || sameTopic(s))) {
        throw new KodaError('core.internal', { detail: `search source ${source.kind} twice` });
      }
      sources.push(source);
    },
    start() {
      if (unsubscribe) return;
      indexer.sync();
      unsubscribe = deps.onFeedAppended(() => indexer.sync());
    },
    query: (input, principal) =>
      runQuery(deps.db, deps.clock.now(), input, (kind, id) => {
        const canRead =
          deps.visible?.(principal, kind, id) ??
          (principal === 'local-desktop' || principal === 'system');
        if (!canRead || kind !== 'pull') return canRead;
        // A number is stable across account changes. A stale index must not return another account's text.
        const source = sources.find((s) => s.kind === 'pull');
        try {
          return !!source && currentDocument(deps.db, source, id);
        } catch {
          return false;
        }
      }),
    messageMatches: (conversationId, q, limit) => messageMatches(deps.db, conversationId, q, limit),
    rebuild() {
      indexer.rebuild();
      return { value: { ok: true }, changeSeq: deps.feed.head() };
    },
    stop() {
      unsubscribe?.();
      unsubscribe = undefined;
    },
  };
}
