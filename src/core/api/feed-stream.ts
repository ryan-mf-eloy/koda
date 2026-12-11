import type { FeedFrame } from '@koda/contracts/rpc';
import { STREAM_LIMITS } from '@koda/contracts/rpc/feed';
import { parseTopic, topicMatches, type ParsedTopic } from '@koda/contracts/topics';
import type { ChangeFeed, ChangeRow } from '../db';
import { KodaError, toIso, type Clock, type EventBus, type KernelEvents } from '../kernel';
import type { StreamCredit } from './ports';
import { CreditWindow } from './streams';
import { Waker } from './waker';

export interface FeedStreamDeps {
  clock: Clock;
  bus: EventBus<KernelEvents>;
  feed: ChangeFeed;
}

export interface FeedStreamOptions {
  after: number;
  /** Topics in the L01 §5.8 grammar (already validated); absent = every row. */
  topics?: readonly string[] | undefined;
  signal: AbortSignal;
  /** The subscription's credit window; absent = a private one nobody acknowledges. */
  credit?: StreamCredit | undefined;
}

type Batch =
  { type: 'resync'; head: number } | { type: 'items'; items: ChangeRow[]; cursor: number };

const READ_PAGE = STREAM_LIMITS.maxItemsPerFrame;

function itemBytes(row: ChangeRow): number {
  return JSON.stringify(row).length;
}

/**
 * Rows after `after` that the filters accept, coalesced by `(topic, entityId)` (L01 §5.7 policy
 * 1): one item per key, carrying the newest `seq`, with the newest `op` except that a `delete`
 * wins. Stops before a row that would add key number `maxKeys + 1`. `cursor` is the last row
 * looked at, filtered or not.
 */
function collect(
  feed: ChangeFeed,
  after: number,
  filters: readonly ParsedTopic[] | undefined,
  maxKeys: number,
): Batch {
  const groups = new Map<string, ChangeRow>();
  let cursor = after;
  for (;;) {
    const read = feed.read(cursor, READ_PAGE);
    if (read.type === 'resync') return read;
    for (const row of read.items) {
      if (!filters || filters.some((filter) => topicMatches(filter, row))) {
        const key = JSON.stringify([row.topic, row.entityId]);
        const previous = groups.get(key);
        if (!previous && groups.size >= maxKeys) return done(groups, cursor);
        const op = previous?.op === 'delete' || row.op === 'delete' ? 'delete' : row.op;
        groups.set(key, { ...row, op });
      }
      cursor = row.seq;
    }
    if (read.items.length < READ_PAGE) return done(groups, cursor);
  }
}

function done(groups: Map<string, ChangeRow>, cursor: number): Batch {
  return { type: 'items', items: [...groups.values()].sort((a, b) => a.seq - b.seq), cursor };
}

/**
 * `feed.changes` (L01 §3.3, §3.4, §5.7, §5.8). Yields:
 * - `items`: coalesced batches of at most 500 rows the `topics` accept, at most one per 50 ms
 *   window after a commit (catch-up from `after` is sent at once);
 * - `resync { head }` when `after` is no longer held or is past the head, or when the pending
 *   backlog no longer fits in the subscriber's credit (the client stopped acknowledging); the
 *   stream then continues from the head with a fresh window;
 * - `heartbeat` after 15 s with no frame;
 * - `end { reason: 'shutdown' }` when the Core stops.
 * Ends when `signal` aborts (iterator return, `streams.cancel`, port close).
 */
export async function* watchChanges(
  deps: FeedStreamDeps,
  options: FeedStreamOptions,
): AsyncGenerator<FeedFrame> {
  const { clock, feed } = deps;
  const { signal } = options;
  const filters = options.topics?.map((topic) => {
    const parsed = parseTopic(topic);
    if (!parsed) throw new KodaError('rpc.invalid_input', { detail: 'invalid: topics' });
    return parsed;
  });
  const credit = options.credit ?? new CreditWindow();
  const waker = new Waker<'append' | 'ack'>(clock);
  const offAppend = deps.bus.on('feed.appended', () => waker.notify('append'));
  const offAck = credit.onAck(() => waker.notify('ack'));
  let cursor = options.after;
  let lastFrameAt = clock.now();
  try {
    while (!signal.aborted) {
      const batch = collect(feed, cursor, filters, STREAM_LIMITS.bufferItems + 1);
      if (batch.type === 'resync') {
        cursor = batch.head;
        credit.reset();
        lastFrameAt = clock.now();
        yield { type: 'resync', head: batch.head };
        continue;
      }
      if (batch.items.length > 0) {
        const room = credit.room();
        const bytes = batch.items.reduce((sum, row) => sum + itemBytes(row), 0);
        if (batch.items.length > room.items || bytes > room.bytes) {
          // The backlog would overflow the subscriber's buffer: drop it (policy 1).
          cursor = feed.head();
          credit.reset();
          lastFrameAt = clock.now();
          yield { type: 'resync', head: cursor };
          continue;
        }
        const items = batch.items.slice(0, STREAM_LIMITS.maxItemsPerFrame);
        const frameCursor =
          items.length === batch.items.length ? batch.cursor : (items.at(-1)?.seq ?? cursor);
        for (const row of items) credit.sent(row.seq, itemBytes(row));
        cursor = frameCursor;
        lastFrameAt = clock.now();
        yield { type: 'items', items, cursor };
        continue;
      }
      cursor = batch.cursor;
      const idleFor = clock.now() - lastFrameAt;
      const reason = await waker.wait(STREAM_LIMITS.heartbeatMs - idleFor, signal);
      if (reason === 'abort') break;
      if (reason === 'timeout') {
        lastFrameAt = clock.now();
        yield { type: 'heartbeat', at: toIso(lastFrameAt) };
      } else if (reason === 'append') {
        await waker.sleep(STREAM_LIMITS.feedCoalesceMs, signal);
      }
    }
    if (isShutdown(signal.reason)) yield { type: 'end', reason: 'shutdown' };
  } finally {
    offAppend();
    offAck();
  }
}

function isShutdown(reason: unknown): boolean {
  return reason instanceof KodaError && reason.code === 'core.shutting_down';
}
