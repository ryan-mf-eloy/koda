import { KodaError } from '@koda/contracts/errors';
import { LEGACY_UNAVAILABLE } from '../legacy/adapters';
import type { InputOf, OutputOf, QueryPath } from '../procedures';
import { getDataLayer } from './runtime';

/**
 * A query outside React (loaders that combine several sources): the cached value when it is
 * fresh, else one fetch through the cache. Rejects with the entry's error, or `rpc.not_found`
 * (detail `legacy-unavailable`) when the procedure is not served.
 */
export async function readQuery<P extends QueryPath>(
  path: P,
  input: InputOf<P>,
): Promise<OutputOf<P>> {
  const cache = getDataLayer().cache;
  const entry = cache.entry(path, input);
  if (entry.status !== 'ready' || entry.stale) await cache.prefetch(path, input);
  if (entry.status === 'ready') return entry.data as OutputOf<P>;
  throw entry.error ?? new KodaError('rpc.not_found', { detail: LEGACY_UNAVAILABLE });
}
