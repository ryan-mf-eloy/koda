import { KodaError } from '@koda/contracts/errors';
import { LEGACY_UNAVAILABLE } from '../legacy/adapters';
import type { InputOf, OutputOf, QueryPath } from '../procedures';
import { getDataLayer } from './runtime';

/**
 * A query outside React (loaders that combine several sources): the cached value when it is
 * fresh, else a fetch through the cache. Rejects with the entry's error, or `rpc.not_found`
 * (detail `legacy-unavailable`) when the procedure is not served.
 */
export async function readQuery<P extends QueryPath>(
  path: P,
  input: InputOf<P>,
): Promise<OutputOf<P>> {
  const layer = getDataLayer();
  if (path === 'agents.draft') {
    return (await layer.readAfterWrites(path, input, 'agents.saveDraft')) as OutputOf<P>;
  }
  const cache = layer.cache;
  const entry = cache.entry(path, input);
  if (entry.status !== 'ready' || entry.stale) await cache.prefetch(path, input);
  // An invalidation can supersede a cold read before the first screen subscribes.
  // Give this loader one fresh attempt without reviving an evicted entry.
  if (
    entry.status === 'loading' &&
    entry.stale &&
    entry.subscribers === 0 &&
    !entry.inflight &&
    entry.retryTimer === undefined &&
    cache.peek(entry.key) === entry
  )
    await cache.prefetch(path, input);
  if (entry.status === 'ready') return entry.data as OutputOf<P>;
  throw entry.error ?? new KodaError('rpc.not_found', { detail: LEGACY_UNAVAILABLE });
}
