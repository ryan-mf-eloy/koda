import type { FeedFrame } from '@koda/contracts/rpc';
import type { ChangeFeed } from '../db';
import type { EventBus, KernelEvents } from '../kernel';

/**
 * `feed.changes` (L01 §3.3): yields `items` frames from `after` onwards, waiting for new commits,
 * or a `resync` frame when `after` is no longer held, after which it continues from the head.
 * Ends when `signal` aborts (client break, abort or port close). Coalescing (50 ms), heartbeats
 * and the per-subscriber buffer limit of L01 §5.7 are not in M0.
 */
export async function* watchChanges(
  deps: { feed: ChangeFeed; bus: EventBus<KernelEvents> },
  after: number,
  signal: AbortSignal | undefined,
): AsyncGenerator<FeedFrame> {
  let cursor = after;
  while (!signal?.aborted) {
    const read = deps.feed.read(cursor);
    if (read.type === 'resync') {
      cursor = read.head;
      yield read;
      continue;
    }
    if (read.items.length > 0) {
      cursor = read.cursor;
      yield { type: 'items', items: read.items, cursor };
      continue;
    }
    try {
      await deps.bus.next('feed.appended', signal);
    } catch {
      return;
    }
  }
}
