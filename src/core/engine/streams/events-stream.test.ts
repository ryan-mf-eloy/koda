import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SessionCursor } from '@koda/contracts/entities/message';
import type { SessionStreamItem } from '@koda/contracts/entities/session-events';
import { seededRandom } from '../../kernel/ids';
import { migratedTestDb } from '../../db/testing';
import { createSessionsService } from '../runs/service';
import { engineHarness, type EngineHarness } from '../runs/testing';
import { sessionEvents, type EventsCredit } from './events-stream';

let h: EngineHarness;
let agentId: string;
let conversationId: string;
let service: ReturnType<typeof createSessionsService>;
let controller: AbortController;
beforeEach(() => {
  h = engineHarness(migratedTestDb());
  ({ agentId, conversationId } = h.addAgent('Ada', { taskLimit: 8 }));
  service = createSessionsService(h.core, (id) => h.conversations.get(id));
  controller = new AbortController();
});
afterEach(() => {
  controller.abort();
  h.close();
});

/** Pulls items until the stream would wait (a pending `next()` that does not settle now). */
async function drain(stream: AsyncGenerator<SessionStreamItem>): Promise<SessionStreamItem[]> {
  const out: SessionStreamItem[] = [];
  for (;;) {
    const next = stream.next();
    const settled = await Promise.race([
      next,
      new Promise<'idle'>((r) => setImmediate(() => r('idle'))),
    ]);
    if (settled === 'idle') {
      pending.set(stream, next);
      return out;
    }
    if (settled.done) return out;
    out.push(settled.value);
  }
}
const pending = new WeakMap<object, Promise<IteratorResult<SessionStreamItem>>>();
async function more(stream: AsyncGenerator<SessionStreamItem>): Promise<SessionStreamItem[]> {
  const first = pending.get(stream);
  pending.delete(stream);
  const out: SessionStreamItem[] = [];
  if (first) {
    const settled = await Promise.race([
      first,
      new Promise<'idle'>((r) => setImmediate(() => r('idle'))),
    ]);
    if (settled === 'idle') {
      pending.set(stream, first);
      return out;
    }
    if (settled.done) return out;
    out.push(settled.value);
  }
  return [...out, ...(await drain(stream))];
}

const open = (after?: SessionCursor, credit?: EventsCredit) =>
  sessionEvents(h.ctx, { conversationId, after, signal: controller.signal, credit });

/** The client of L06 §5.2 step 5: block text from snapshots, closed blocks and deltas. */
function client() {
  const blocks = new Map<string, string>();
  let cursor: SessionCursor | undefined;
  return {
    blocks,
    get cursor() {
      return cursor;
    },
    apply(items: readonly SessionStreamItem[]) {
      for (const item of items) {
        if (item.kind === 'live.snapshot') {
          cursor = item.asOf;
          for (const s of item.streaming) blocks.set(`${s.messageId}:${s.blockIndex}`, s.text);
        } else if (item.kind === 'event') {
          cursor = { sessionId: item.sessionId, seq: item.seq };
          const p = item.payload as {
            messageId?: string;
            index?: number;
            block?: { markdown?: string };
          };
          if (
            (item.type === 'message.block_snapshot' || item.type === 'message.block_closed') &&
            typeof p.block?.markdown === 'string'
          ) {
            blocks.set(`${p.messageId}:${p.index}`, p.block.markdown);
          }
        } else if (item.kind === 'delta' && item.channel === 'text') {
          const key = `${item.messageId}:${item.blockIndex}`;
          const text = blocks.get(key) ?? '';
          if (item.offset === text.length) blocks.set(key, text + item.text);
          else if (item.offset < text.length && item.offset + item.text.length > text.length) {
            blocks.set(key, text + item.text.slice(text.length - item.offset));
          }
        }
      }
    },
  };
}

describe('sessions.events (L06 §5.2)', () => {
  it('L06 AC 13: reloading mid-stream with after = asOf reproduces the exact text', async () => {
    const random = seededRandom(7);
    for (let round = 0; round < 5; round += 1) {
      const { runId } = h.send(conversationId, `q${round}`);
      const messageId = h.core.writer.startAgentMessage(runId, agentId);
      const words = Array.from({ length: 200 }, (_, i) => `w${round}.${i} `);
      const full = words.join('');
      const reloadAt = Math.floor(random() * words.length);
      let c: ReturnType<typeof client> | undefined;
      let stream: AsyncGenerator<SessionStreamItem> | undefined;
      for (let i = 0; i < words.length; i += 1) {
        if (i === reloadAt) {
          const page = service.messagesList({ conversationId, limit: 50 });
          c = client();
          stream = open(page.asOf);
          c.apply(await drain(stream));
        }
        h.core.writer.delta(messageId, 'text', words[i] ?? '');
        h.clock.advance(Math.floor(random() * 40));
        if (stream && c) c.apply(await more(stream));
      }
      h.ctx.hub.flush();
      if (stream && c) c.apply(await more(stream));
      expect(c?.blocks.get(`${messageId}:0`)).toBe(full);
      h.core.writer.complete(messageId, 'complete');
      h.core.transitions.apply(runId, 'final', 'system');
      controller.abort();
      controller = new AbortController();
    }
  });

  it('L06 AC 14: a subscriber out of credit gets lagged; resubscribing yields the same transcript', async () => {
    let room = 5;
    const credit: EventsCredit = { exhausted: () => room <= 0, sent: () => void (room -= 1) };
    const start = service.messagesList({ conversationId, limit: 50 }).asOf;
    const slow = open(start, credit);
    const fast = open(start);
    const a = client();
    const b = client();
    for (let i = 0; i < 4; i += 1) h.send(conversationId, `m${i}`);
    const first = await drain(slow);
    expect(first.at(-1)?.kind).toBe('lagged');
    a.apply(first);
    const lagged = first.at(-1);
    const resume = open(lagged?.kind === 'lagged' ? lagged.resumeAfter : undefined);
    a.apply(await drain(resume));
    b.apply(await drain(fast));
    const seqs = (items: SessionStreamItem[]) =>
      items.flatMap((i) => (i.kind === 'event' ? [i.seq] : []));
    expect(a.cursor).toEqual(b.cursor);
    expect(seqs(first).length).toBeGreaterThan(0);
  });

  it('L06 AC 47: a cursor beyond last_seq gets resync', async () => {
    const asOf = service.messagesList({ conversationId, limit: 50 }).asOf;
    const items = await drain(open({ sessionId: asOf.sessionId, seq: asOf.seq + 100 }));
    expect(items[0]).toEqual({ kind: 'resync', head: asOf });
  });

  it('crosses a clear: remaining events, session.switched, then the new session', async () => {
    const asOf = service.messagesList({ conversationId, limit: 50 }).asOf;
    const stream = open(asOf);
    await drain(stream);
    const cleared = service.clear(conversationId, 'local-desktop').value.sessionId;
    h.send(conversationId, 'new');
    const items = await more(stream);
    const switched = items.find((i) => i.kind === 'session.switched');
    expect(switched).toMatchObject({
      fromSessionId: asOf.sessionId,
      toSessionId: cleared,
      reason: 'clear',
    });
    const after = items.slice(items.indexOf(switched as SessionStreamItem) + 1);
    expect(
      after
        .filter((i) => i.kind === 'event')
        .every((i) => i.kind === 'event' && i.sessionId === cleared),
    ).toBe(true);
    // A resubscriber holding the old session's cursor is moved over the same way.
    const late = await drain(open(asOf));
    expect(late.some((i) => i.kind === 'session.switched')).toBe(true);
  });

  it('sends a heartbeat after 15 s without items', async () => {
    const stream = open(service.messagesList({ conversationId, limit: 50 }).asOf);
    await drain(stream);
    h.clock.advance(15_000);
    expect((await more(stream)).map((i) => i.kind)).toEqual(['heartbeat']);
  });
});
