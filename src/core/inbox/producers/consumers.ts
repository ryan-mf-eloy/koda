import type { WriteTx } from '../../db';
import { createProjection } from '../needs-you/project';
import { countRows } from '../needs-you/store';
import { eventsHead, hasEventsAfter, readEvents, type ConsumedEvent } from './events';
import { createProducers } from './handle';
import type { InboxConsumerDeps, InboxConsumers } from './ports';

/** Cursors of the durable consumers (L18 §5.x, L25 §3.4), in `kernel_meta`. */
const INBOX_CURSOR = 'consumer.inbox';
const NEEDS_YOU_CURSOR = 'consumer.needs-you';

const BATCH = 200;

/**
 * The `inbox` and `needs-you` consumers (L25 §3.4): each reads the stored events after its own
 * cursor and handles a batch in one transaction, so a crash repeats at most the batch and the
 * handlers (derived from current state) are idempotent. The inbox consumer runs first, so the
 * needs-you row finds the item that stands for it. A missing needs-you cursor rebuilds the rows
 * from runs and approvals (AC 23).
 */
export function createInboxConsumers(deps: InboxConsumerDeps): InboxConsumers {
  const { db, meta, feed, bus } = deps;
  const producers = createProducers(deps);
  const projection = createProjection(deps);
  let draining = false;
  let off: (() => void) | undefined;

  function guarded(tx: WriteTx, event: ConsumedEvent, fn: () => boolean | void): boolean {
    tx.conn.exec('savepoint consume');
    try {
      const changed = fn() === true;
      tx.conn.exec('release consume');
      return changed;
    } catch (error) {
      tx.conn.exec('rollback to consume');
      tx.conn.exec('release consume');
      deps.warn('inbox consumer skipped an event', {
        event: event.name,
        seq: event.seq,
        error: error instanceof Error ? error.message : 'unknown',
      });
      return false;
    }
  }

  /** One batch for one consumer; true when it consumed events (so another pass may find more). */
  function step(
    cursorKey: string,
    handle: (event: ConsumedEvent, tx: WriteTx) => boolean,
  ): boolean {
    const stored = meta.get(cursorKey);
    const start = typeof stored === 'number' ? stored : 0;
    if (!hasEventsAfter(db.conn, start)) return false;
    return db.write((tx) => {
      const { events, last, full } = readEvents(tx, start, BATCH);
      let changed = false;
      for (const event of events) {
        if (guarded(tx, event, () => handle(event, tx))) changed = true;
      }
      const next = last === undefined || !full ? eventsHead(tx) : last;
      if (next !== start) meta.set(tx, cursorKey, next);
      if (changed) announce(tx);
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
      meta.set(tx, NEEDS_YOU_CURSOR, eventsHead(tx));
      if (had > 0 || countRows(tx) > 0) announce(tx);
    });
  }

  function drain(): void {
    if (draining) return;
    draining = true;
    try {
      if (meta.get(NEEDS_YOU_CURSOR) === undefined) rebuild();
      let more = true;
      while (more) {
        const produced = step(INBOX_CURSOR, (event, tx) => {
          producers.closeForms(event, tx);
          producers.apply(event, tx);
          return false;
        });
        const projected = step(NEEDS_YOU_CURSOR, (event, tx) => projection.apply(event, tx));
        more = produced || projected;
      }
    } finally {
      draining = false;
    }
  }

  return {
    start() {
      off?.();
      off = deps.onFeedAppended(drain);
      drain();
    },
    stop() {
      off?.();
      off = undefined;
    },
    drain,
    rebuild,
  };
}
