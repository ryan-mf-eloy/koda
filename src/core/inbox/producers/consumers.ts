import type { WriteTx } from '../../db';
import { createProjection } from '../needs-you/project';
import { countRows } from '../needs-you/store';
import { eventsHead, hasEventsAfter, readEvents, type ConsumedEvent } from './events';
import { createProducers } from './handle';
import type { InboxConsumerDeps, InboxConsumers } from './ports';

/** Names of the two durable consumers (L18 §2.5, L25 §3.4). */
const INBOX = 'inbox';
const NEEDS_YOU = 'needs-you';

const BATCH = 200;
/** A handler that throws is tried this many times in all before its event is passed over. */
export const MAX_EVENT_ATTEMPTS = 3;
/** The wait before a failed event is tried again when nothing else wakes the consumers. */
export const RETRY_MS = 1_000;

/**
 * The `inbox` and `needs-you` consumers (L25 §3.4): each reads the stored events after its own
 * cursor and handles a batch in one transaction, so a crash repeats at most the batch and the
 * handlers (derived from current state) are idempotent. The inbox consumer runs first, so the
 * needs-you row finds the item that stands for it. A missing needs-you cursor rebuilds the rows
 * from runs and approvals (AC 23).
 *
 * A handler that throws (adv-m3 renderer #14) stops its batch there: the cursor stays before the
 * event and the batch is tried again (at the next feed append, or after `RETRY_MS`), at most
 * `MAX_EVENT_ATTEMPTS` times; then the event is passed over with a warning and the needs-you rows
 * are rebuilt from state. `start` also rebuilds them once after catching up (boot consistency).
 * A missing inbox cursor starts at the newest event (L18 §2.5).
 */
export function createInboxConsumers(deps: InboxConsumerDeps): InboxConsumers {
  const { db, cursors, feed, bus } = deps;
  const producers = createProducers(deps);
  const projection = createProjection(deps);
  let draining = false;
  let off: (() => void) | undefined;
  /** Failed attempts per `consumer:seq`. */
  const attempts = new Map<string, number>();
  let retryTimer: (() => void) | undefined;
  let rebuildNeeded = false;

  type Outcome = 'ok' | 'changed' | 'retry' | 'skipped';

  function guarded(
    tx: WriteTx,
    consumer: string,
    event: ConsumedEvent,
    fn: () => boolean | void,
  ): Outcome {
    const key = `${consumer}:${event.seq.toString()}`;
    tx.conn.exec('savepoint consume');
    try {
      const changed = fn() === true;
      tx.conn.exec('release consume');
      attempts.delete(key);
      return changed ? 'changed' : 'ok';
    } catch (error) {
      tx.conn.exec('rollback to consume');
      tx.conn.exec('release consume');
      const tried = (attempts.get(key) ?? 0) + 1;
      const fields = {
        event: event.name,
        seq: event.seq,
        attempt: tried,
        error: error instanceof Error ? error.message : 'unknown',
      };
      if (tried < MAX_EVENT_ATTEMPTS) {
        attempts.set(key, tried);
        deps.warn('inbox consumer will retry an event', fields);
        return 'retry';
      }
      attempts.delete(key);
      deps.warn('inbox consumer passed over an event', fields);
      rebuildNeeded = true;
      return 'skipped';
    }
  }

  function scheduleRetry(): void {
    if (retryTimer || !off) return;
    retryTimer = deps.clock.setTimer(RETRY_MS, () => {
      retryTimer = undefined;
      drain();
    });
  }

  /** One batch for one consumer; true when it consumed events (so another pass may find more). */
  function step(consumer: string, handle: (event: ConsumedEvent, tx: WriteTx) => boolean): boolean {
    const start = cursors.get(consumer) ?? 0;
    if (!hasEventsAfter(db.conn, start)) return false;
    return db.write((tx) => {
      const { events, last, full } = readEvents(tx, start, BATCH);
      let changed = false;
      let stoppedAt: number | undefined;
      for (const event of events) {
        const outcome = guarded(tx, consumer, event, () => handle(event, tx));
        if (outcome === 'retry') {
          // Not advanced past a failed event: the batch resumes there (adv-m3 renderer #14).
          stoppedAt = event.seq - 1;
          break;
        }
        if (outcome === 'changed') changed = true;
      }
      const next =
        stoppedAt !== undefined ? stoppedAt : last === undefined || !full ? eventsHead(tx) : last;
      if (next !== start) cursors.set(tx, consumer, next);
      if (changed) announce(tx);
      if (stoppedAt !== undefined) {
        tx.afterCommit(scheduleRetry);
        return false;
      }
      return last !== undefined;
    });
  }

  /** A projection change: the `inbox` feed topic refetches and `needs_you.changed` follows. */
  function announce(tx: WriteTx): void {
    feed.append(tx, [{ topic: 'inbox', entityId: null, op: 'invalidate' }]);
    const count = countRows(tx);
    tx.afterCommit(() => bus.emit('needs_you.changed', { count }));
  }

  function rebuild(): void {
    db.write((tx) => {
      const had = countRows(tx);
      projection.rebuild(tx);
      cursors.set(tx, NEEDS_YOU, eventsHead(tx));
      if (had > 0 || countRows(tx) > 0) announce(tx);
    });
  }

  function moveInboxToHead(tx: WriteTx): void {
    cursors.set(tx, INBOX, eventsHead(tx));
  }

  function drain(): void {
    if (draining) return;
    draining = true;
    try {
      if (cursors.get(NEEDS_YOU) === undefined) rebuild();
      let more = true;
      while (more) {
        const produced = step(INBOX, (event, tx) => {
          producers.closeForms(event, tx);
          producers.apply(event, tx);
          return false;
        });
        const projected = step(NEEDS_YOU, (event, tx) => projection.apply(event, tx));
        more = produced || projected;
      }
      if (rebuildNeeded) {
        rebuildNeeded = false;
        rebuild();
      }
    } finally {
      draining = false;
    }
  }

  return {
    start() {
      off?.();
      // No cursor: a new workspace, or an imported one, whose old events must not repeat items.
      if (cursors.get(INBOX) === undefined) db.write(moveInboxToHead);
      off = deps.onFeedAppended(drain);
      drain();
      // The last events may be ones the inbox never reads. Its cursor still limits pruning.
      if (!retryTimer) db.write(moveInboxToHead);
      // Boot consistency (adv-m3 renderer #14): the rows match the runs and approvals as stored,
      // whatever an earlier process passed over.
      rebuild();
    },
    stop() {
      off?.();
      off = undefined;
      retryTimer?.();
      retryTimer = undefined;
    },
    drain,
    rebuild,
  };
}
