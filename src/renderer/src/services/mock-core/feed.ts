import { parseTopic, topicMatches, type ParsedTopic } from '@koda/contracts/topics';
import type { MockChange, MockKernel } from './kernel';

/** L01 §5.7/§5.8 numbers the mock feed honours (mirrors `STREAM_LIMITS`, which pulls Zod). */
export const MOCK_FEED_LIMITS = {
  maxItemsPerFrame: 500,
  bufferItems: 2_000,
  heartbeatMs: 15_000,
  coalesceMs: 50,
} as const;

export type MockFeedFrame =
  | { type: 'items'; items: MockChange[]; cursor: number }
  | { type: 'resync'; head: number }
  | { type: 'heartbeat'; at: string }
  | { type: 'end'; reason: 'completed' | 'shutdown' };

interface Subscription {
  acked: number;
  /** `seq` of every item sent and not yet acknowledged. */
  unacked: number[];
  cancelled: boolean;
  wake?: () => void;
}

/** Only the last change per `(topic, entityId)` (L01 §5.8 credit rule, step 1). */
function coalesce(items: MockChange[]): MockChange[] {
  const last = new Map<string, MockChange>();
  for (const item of items) {
    const key = `${item.topic}\u0000${item.entityId ?? ''}`;
    last.delete(key);
    last.set(key, item);
  }
  return [...last.values()];
}

/**
 * `feed.changes`, `streams.ack` and `streams.cancel` of the mock Core: frames of at most 500
 * items, changes coalesced for 50 ms, a heartbeat every 15 s, and the credit rule (more than
 * 2 000 unacknowledged items: coalesce, then `resync`).
 */
export class MockFeed {
  private readonly subscriptions = new Map<string, Subscription>();
  private anonymous = 0;

  constructor(private readonly kernel: MockKernel) {}

  get activeStreams(): number {
    return this.subscriptions.size;
  }

  ack(streamId: string, cursor: unknown): void {
    const sub = this.subscriptions.get(streamId);
    if (!sub || typeof cursor !== 'number') return;
    sub.acked = Math.max(sub.acked, cursor);
    sub.unacked = sub.unacked.filter((seq) => seq > sub.acked);
    sub.wake?.();
  }

  cancel(streamId: string): void {
    const sub = this.subscriptions.get(streamId);
    if (!sub) return;
    sub.cancelled = true;
    sub.wake?.();
  }

  async *changes(
    input: { after: number; topics?: readonly string[]; streamId?: string },
    signal?: AbortSignal,
  ): AsyncGenerator<MockFeedFrame, void, undefined> {
    const id = input.streamId ?? `anonymous-${(this.anonymous += 1)}`;
    const sub: Subscription = { acked: input.after, unacked: [], cancelled: false };
    this.subscriptions.set(id, sub);
    const filters = (input.topics ?? [])
      .map(parseTopic)
      .filter((t): t is ParsedTopic => t !== undefined);
    const wanted = (item: MockChange): boolean =>
      filters.length === 0 || filters.some((filter) => topicMatches(filter, item));
    try {
      if (input.after < this.kernel.floor || input.after > this.kernel.head) {
        yield { type: 'resync', head: this.kernel.head };
        return;
      }
      let cursor = input.after;
      for (;;) {
        if (signal?.aborted || sub.cancelled) return;
        const pending = this.kernel.changesAfter(cursor);
        const last = pending[pending.length - 1];
        if (last) {
          let items = pending.filter(wanted);
          let coalesced = false;
          while (items.length > 0) {
            const room = MOCK_FEED_LIMITS.bufferItems - sub.unacked.length;
            if (items.length > room && !coalesced) {
              items = coalesce(items);
              coalesced = true;
              continue;
            }
            const size = Math.min(items.length, room, MOCK_FEED_LIMITS.maxItemsPerFrame);
            if (size <= 0) {
              // Credit exhausted and nothing left to coalesce: the client must refetch.
              yield { type: 'resync', head: this.kernel.head };
              return;
            }
            const chunk = items.slice(0, size);
            items = items.slice(size);
            const chunkLast = chunk[chunk.length - 1];
            if (!chunkLast) break;
            sub.unacked.push(...chunk.map((item) => item.seq));
            yield {
              type: 'items',
              items: chunk.map((item) => ({ ...item })),
              cursor: chunkLast.seq,
            };
          }
          cursor = last.seq;
          continue;
        }
        const woke = await this.wait(sub, signal);
        if (woke === 'stop') return;
        if (woke === 'heartbeat') yield { type: 'heartbeat', at: this.kernel.iso() };
      }
    } finally {
      this.subscriptions.delete(id);
    }
  }

  /** Waits for a change (then 50 ms more, to coalesce), a heartbeat, or the end. */
  private wait(sub: Subscription, signal?: AbortSignal): Promise<'change' | 'heartbeat' | 'stop'> {
    const { timers } = this.kernel;
    return new Promise((resolve) => {
      let settled = false;
      const handles: unknown[] = [];
      const finish = (outcome: 'change' | 'heartbeat' | 'stop'): void => {
        if (settled) return;
        settled = true;
        for (const handle of handles) timers.clearTimeout(handle);
        offChange();
        signal?.removeEventListener('abort', onAbort);
        sub.wake = undefined;
        resolve(outcome);
      };
      const onAbort = (): void => finish('stop');
      const offChange = this.kernel.onChange(() => {
        handles.push(timers.setTimeout(() => finish('change'), MOCK_FEED_LIMITS.coalesceMs));
      });
      sub.wake = () => {
        if (sub.cancelled) finish('stop');
      };
      signal?.addEventListener('abort', onAbort);
      handles.push(timers.setTimeout(() => finish('heartbeat'), MOCK_FEED_LIMITS.heartbeatMs));
    });
  }
}
