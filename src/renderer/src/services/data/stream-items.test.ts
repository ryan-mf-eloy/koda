import { describe, expect, it } from 'vitest';
import { itemFrame } from './streams';

const cursor = { sessionId: 'ses_a', seq: 3 };

describe('M3 stream items as frames (L06 §3.3, L10 §3.3, L22 §3.2)', () => {
  it('reads a sessions.events event by its own cursor, even though it carries a `type`', () => {
    const item = { kind: 'event', sessionId: 'ses_a', seq: 4, type: 'run.started', payload: {} };
    expect(itemFrame('sessions.events', item, cursor)).toEqual({
      type: 'items',
      items: [item],
      cursor: { sessionId: 'ses_a', seq: 4 },
    });
  });

  it('keeps the cursor on a delta and moves it on a snapshot or a switch', () => {
    const delta = { kind: 'delta', messageId: 'msg_a', offset: 0, text: 'x' };
    expect(itemFrame('sessions.events', delta, cursor)).toMatchObject({ cursor });
    const snapshot = { kind: 'live.snapshot', asOf: { sessionId: 'ses_a', seq: 9 } };
    expect(itemFrame('sessions.events', snapshot, cursor)).toMatchObject({
      cursor: { sessionId: 'ses_a', seq: 9 },
    });
    const switched = { kind: 'session.switched', toSessionId: 'ses_b' };
    expect(itemFrame('sessions.events', switched, cursor)).toMatchObject({
      cursor: { sessionId: 'ses_b', seq: 0 },
    });
  });

  it('turns lagged, resync and heartbeat items into their frames', () => {
    expect(itemFrame('sessions.events', { kind: 'lagged', resumeAfter: cursor }, null)).toEqual({
      type: 'lagged',
      resumeAfter: cursor,
    });
    expect(itemFrame('sessions.events', { kind: 'resync', head: cursor }, null)).toEqual({
      type: 'resync',
      head: cursor,
    });
    expect(itemFrame('sessions.events', { kind: 'heartbeat', at: 'now' }, null)).toEqual({
      type: 'heartbeat',
      at: 'now',
    });
  });

  it('agents.live resumes from the item seq; status.watch is a latest-value snapshot', () => {
    expect(itemFrame('agents.live', { seq: 7, agentId: 'agt_a' }, 2)).toMatchObject({
      type: 'items',
      cursor: 7,
    });
    expect(itemFrame('status.watch', { seq: 5, full: {} }, 2)).toEqual({
      type: 'snapshot',
      value: { seq: 5, full: {} },
      cursor: 5,
    });
  });

  it('passes L01 frames of the other streams through unchanged', () => {
    const frame = { type: 'heartbeat', at: 'now' };
    expect(itemFrame('jobs.watch', frame, null)).toBe(frame);
  });
});
