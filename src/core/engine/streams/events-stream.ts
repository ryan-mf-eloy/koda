import type { SessionCursor } from '@koda/contracts/entities/message';
import {
  LiveSnapshotItemSchema,
  type SessionStreamItem,
} from '@koda/contracts/entities/session-events';
import { STREAM_LIMITS } from '@koda/contracts/rpc/feed';
import { KodaError, toIso } from '../../kernel';
import { READ_PAGE, toEventItem } from '../log/log';
import type { EngineCtx } from '../runs/context';
import { liveFactsOf } from '../runs/live';
import { NON_TERMINAL_SQL, type RunRow } from '../runs/rows';
import { activeSession, ensureActive, readSession } from '../sessions/sessions';
import type { LiveItem } from './hub';
import { Waker } from '../../kernel';

/**
 * `sessions.events` (L06 §5.2). Subscribes to the live hub first and buffers, replays persisted
 * events after `after` in pages of 500, sends `live.snapshot` (open runs and the in-memory text of
 * every streaming block), then flushes the buffer dropping events already sent and deltas the
 * snapshot covers. A cursor of a closed session gets that session's remaining events, then
 * `session.switched`, then the active session from seq 0. A cursor beyond `last_seq` (restored
 * data) gets `resync`. When the subscriber's credit is spent it gets `lagged { resumeAfter }` and
 * the stream ends (L01 §5.7); resubscribing with `after: resumeAfter` continues exactly. A
 * `heartbeat` follows 15 s without items.
 */

/** The credit window of the subscription (L01 §5.7; structurally `api`'s `StreamCredit`). */
export interface EventsCredit {
  exhausted(): boolean;
  sent(position: number, bytes: number): void;
}

export interface EventsOptions {
  conversationId: string;
  after?: SessionCursor | undefined;
  signal: AbortSignal;
  credit?: EventsCredit | undefined;
}

const MAX_SNAPSHOT_RUNS = 32;

function snapshotRuns(ctx: EngineCtx, conversationId: string) {
  const rows = ctx.db.conn
    .prepare(
      `select * from runs where conversation_id = ? and status in ${NON_TERMINAL_SQL}
        order by queue_ord limit ?`,
    )
    .all(conversationId, MAX_SNAPSHOT_RUNS) as RunRow[];
  return rows.map((row) => liveFactsOf(ctx, row));
}

export async function* sessionEvents(
  ctx: EngineCtx,
  options: EventsOptions,
): AsyncGenerator<SessionStreamItem> {
  const { conversationId, signal } = options;
  const exists = ctx.db.conn
    .prepare('select 1 from conversations where id = ? and deleted_at is null')
    .get(conversationId);
  if (!exists) throw new KodaError('conversation.not_found', { params: { id: conversationId } });

  const buffer: LiveItem[] = [];
  const waker = new Waker<'live'>(ctx.clock);
  const off = ctx.hub.subscribe(conversationId, (items) => {
    buffer.push(...items);
    waker.notify('live');
  });
  let lastFrameAt: number;
  /** Where the client is: the session it reads and the last seq it has of it. */
  let at: SessionCursor;
  /** Text length per streaming block the snapshot already gave (deltas before it are dropped). */
  const covered = new Map<string, number>();

  const emit = (item: SessionStreamItem, position: number): SessionStreamItem | 'lagged' => {
    if (options.credit?.exhausted()) return 'lagged';
    options.credit?.sent(position, JSON.stringify(item).length);
    lastFrameAt = ctx.clock.now();
    return item;
  };
  const lagged = (): SessionStreamItem => ({
    kind: 'lagged',
    resumeAfter: { ...at },
  });

  try {
    const active =
      activeSession(ctx.db, conversationId) ??
      ctx.db.write((tx) => ensureActive(ctx, tx, conversationId, 'system'));
    const after = options.after;
    const from = after ? readSession(ctx.db, after.sessionId) : undefined;
    if (after && (!from || from.conversation_id !== conversationId || after.seq > from.last_seq)) {
      yield {
        kind: 'resync',
        head: { sessionId: active.id, seq: active.last_seq },
      };
      at = { sessionId: active.id, seq: active.last_seq };
    } else {
      at = after
        ? { sessionId: after.sessionId, seq: after.seq }
        : { sessionId: active.id, seq: active.last_seq };
    }

    // Persisted events (step 2), crossing to the active session when the cursor is older (step 6).
    for (;;) {
      for (;;) {
        const page = ctx.log.read(at.sessionId, at.seq, READ_PAGE);
        for (const event of page) {
          const out = emit(toEventItem(event), event.seq);
          if (out === 'lagged') {
            yield lagged();
            return;
          }
          yield out;
          at = { sessionId: at.sessionId, seq: event.seq };
        }
        // Tombstoned rows are skipped by `read`: move past them too.
        const head = ctx.log.lastSeq(at.sessionId);
        if (page.length < READ_PAGE) {
          at = { sessionId: at.sessionId, seq: Math.max(at.seq, head) };
          break;
        }
      }
      const now = activeSession(ctx.db, conversationId);
      if (!now || now.id === at.sessionId) break;
      yield {
        kind: 'session.switched',
        fromSessionId: at.sessionId,
        toSessionId: now.id,
        reason: now.opened_reason,
      };
      at = { sessionId: now.id, seq: 0 };
    }

    // Live snapshot (step 3).
    const streaming = ctx.hub.streamingIn(at.sessionId).map((block) => {
      covered.set(`${block.messageId}:${block.blockIndex}`, block.text.length);
      return { messageId: block.messageId, blockIndex: block.blockIndex, text: block.text };
    });
    yield LiveSnapshotItemSchema.parse({
      kind: 'live.snapshot',
      asOf: { sessionId: at.sessionId, seq: at.seq },
      runs: snapshotRuns(ctx, conversationId),
      streaming,
    });
    lastFrameAt = ctx.clock.now();

    // Live (step 4).
    while (!signal.aborted) {
      while (buffer.length > 0) {
        const item = buffer.shift();
        if (!item) break;
        if (item.kind === 'event') {
          if (item.sessionId !== at.sessionId || item.seq <= at.seq) continue;
          const out = emit(item, item.seq);
          if (out === 'lagged') {
            yield lagged();
            return;
          }
          yield out;
          at = { sessionId: at.sessionId, seq: item.seq };
        } else if (item.kind === 'delta') {
          const seen = covered.get(`${item.messageId}:${item.blockIndex}`);
          if (seen !== undefined && item.offset + item.text.length <= seen) continue;
          const out = emit(item, at.seq);
          if (out === 'lagged') {
            yield lagged();
            return;
          }
          yield out;
        } else {
          if (item.toSessionId === at.sessionId) continue;
          // Events of the closing session not yet delivered come first.
          for (const event of ctx.log.read(at.sessionId, at.seq, READ_PAGE)) {
            yield toEventItem(event);
          }
          yield item;
          at = { sessionId: item.toSessionId, seq: 0 };
          // The new session's first events may already be in the buffer or only in the log.
          for (const event of ctx.log.read(at.sessionId, 0, READ_PAGE)) {
            yield toEventItem(event);
            at = { sessionId: at.sessionId, seq: event.seq };
          }
        }
      }
      const reason = await waker.wait(
        STREAM_LIMITS.heartbeatMs - (ctx.clock.now() - lastFrameAt),
        signal,
      );
      if (reason === 'abort') break;
      if (reason === 'timeout') {
        lastFrameAt = ctx.clock.now();
        yield { kind: 'heartbeat', at: toIso(lastFrameAt) };
      }
    }
  } finally {
    off();
  }
}
