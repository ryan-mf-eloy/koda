import { principalKind } from '@koda/contracts/principal';
import type { Clock } from '../kernel';
import type { RateLimiter } from './ports';

/** L01 §5.10: 200 calls/s with a burst of 400 per client. Remote limits are L24's (M10). */
export const LOCAL_RATE = { perSecond: 200, burst: 400 } as const;

interface Bucket {
  tokens: number;
  at: number;
}

/**
 * A token bucket per client (`principal` + `clientId`): `burst` tokens, refilled at `perSecond`.
 * `take` answers `null` when the call may run, else the wait in ms until one token is back.
 * Buckets of clients that went quiet are dropped once full, so the map stays small.
 */
export function createRateLimiter(clock: Clock, rate = LOCAL_RATE): RateLimiter {
  const buckets = new Map<string, Bucket>();
  const msPerToken = 1_000 / rate.perSecond;
  return {
    take(principal, clientId) {
      // The bridge-internal client and the Core itself are not rate limited.
      if (principalKind(principal) === 'system') return null;
      const key = `${principal}\u0000${clientId}`;
      const now = clock.now();
      const bucket = buckets.get(key) ?? { tokens: rate.burst, at: now };
      bucket.tokens = Math.min(rate.burst, bucket.tokens + (now - bucket.at) / msPerToken);
      bucket.at = now;
      if (bucket.tokens >= 1) {
        bucket.tokens -= 1;
        buckets.set(key, bucket);
        if (buckets.size > 1_024) prune(buckets, now, rate.burst, msPerToken);
        return null;
      }
      buckets.set(key, bucket);
      return Math.max(1, Math.ceil((1 - bucket.tokens) * msPerToken));
    },
  };
}

function prune(buckets: Map<string, Bucket>, now: number, burst: number, msPerToken: number) {
  for (const [key, bucket] of buckets) {
    if (bucket.tokens + (now - bucket.at) / msPerToken >= burst) buckets.delete(key);
  }
}
