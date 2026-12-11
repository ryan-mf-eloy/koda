import type { Clock, Logger } from '../kernel';
import { KodaError } from '../kernel';
import type { ChangeFeed, Db, KernelMeta } from '../db';
import { createIndexer } from './indexer';
import type { SearchService, SearchSource } from './ports';
import { runQuery } from './ranking';

export interface SearchDeps {
  db: Db;
  feed: ChangeFeed;
  meta: KernelMeta;
  clock: Clock;
  logger: Logger;
  /** Subscribes to the kernel bus `feed.appended`; returns the unsubscribe. */
  onFeedAppended(handler: () => void): () => void;
}

/**
 * The search module (L25 M1): a registry of owners' sources, the feed-following indexer and
 * `search.query`. The query reads the writer connection: M1 has no read workers (L02 §5.3 arrives
 * with them), and the M1 index is agents and conversations only.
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
      if (sources.some((s) => s.kind === source.kind || s.topic === source.topic)) {
        throw new KodaError('core.internal', { detail: `search source ${source.kind} twice` });
      }
      sources.push(source);
    },
    start() {
      if (unsubscribe) return;
      indexer.sync();
      unsubscribe = deps.onFeedAppended(() => indexer.sync());
    },
    query: (input) => runQuery(deps.db, deps.clock.now(), input),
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
