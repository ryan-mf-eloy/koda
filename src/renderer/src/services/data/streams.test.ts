import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockCore, MOCK_FEED_LIMITS, type MockFeedFrame } from '../mock-core';
import { realTimers } from '../transport/types';
import { STREAM_TIMING, StreamRegistry, type StreamFrame } from './streams';

/** A server stream the test feeds frame by frame. */
class FakeStream implements AsyncIterator<unknown> {
  private queue: unknown[] = [];
  private waiting: ((result: IteratorResult<unknown>) => void) | undefined;

  push(frame: StreamFrame): void {
    if (this.waiting) {
      const resolve = this.waiting;
      this.waiting = undefined;
      resolve({ value: frame, done: false });
    } else this.queue.push(frame);
  }

  next(): Promise<IteratorResult<unknown>> {
    if (this.queue.length > 0) return Promise.resolve({ value: this.queue.shift(), done: false });
    return new Promise((resolve) => {
      this.waiting = resolve;
    });
  }

  return(): Promise<IteratorResult<unknown>> {
    return Promise.resolve({ value: undefined, done: true });
  }
}

function setup(
  refreshInput?: (path: string, input: Record<string, unknown>) => Record<string, unknown>,
) {
  const opened: { input: Record<string, unknown>; stream: FakeStream }[] = [];
  const acks: { streamId: string; cursor: unknown; at: number }[] = [];
  let ids = 0;
  const registry = new StreamRegistry({
    timers: realTimers,
    isReady: () => true,
    newStreamId: () => `stream-${(ids += 1).toString().padStart(4, '0')}`,
    seen: () => {},
    open: (_path, input) => {
      const stream = new FakeStream();
      opened.push({ input: input as Record<string, unknown>, stream });
      return Promise.resolve(stream);
    },
    ack: (streamId, cursor) => acks.push({ streamId, cursor, at: Date.now() }),
    ...(refreshInput ? { refreshInput } : {}),
  });
  const last = () => {
    const entry = opened.at(-1);
    if (!entry) throw new Error('no stream opened');
    return entry;
  };
  return { registry, opened, acks, last };
}

const items = (cursor: number): StreamFrame => ({
  type: 'items',
  items: [{ seq: cursor }],
  cursor,
});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('streams (L30 §5.7)', () => {
  it.each(['mcp.authFlow', 'integrations.connectFlow', 'mcp.runtimeJob'] as const)(
    'replays %s from the operation id after disconnect and when a viewer returns during grace',
    async (path) => {
      const { registry, opened, last } = setup();
      const key = path === 'mcp.runtimeJob' ? { jobId: 'job_1' } : { flowId: 'flow_1' };
      const off = registry.subscribe(path, key, () => {});
      last().stream.push(items(1));
      await vi.advanceTimersByTimeAsync(0);
      expect(registry.cursorOf(path, key)).toBe(1);
      registry.dropAll();
      registry.reopenAll();
      expect(last().input).toMatchObject(key);
      expect(last().input).not.toHaveProperty('after');
      off();
      last().stream.push(items(2));
      await vi.advanceTimersByTimeAsync(10);
      const resumed = vi.fn();
      const close = registry.subscribe(path, key, resumed);
      expect(opened).toHaveLength(3);
      expect(last().input).not.toHaveProperty('after');
      last().stream.push(items(3));
      await vi.advanceTimersByTimeAsync(0);
      expect(resumed).toHaveBeenCalledExactlyOnceWith(items(3));
      close();
    },
  );
  it('computes the input again on every open, so a reconnect sends the state of the moment (adv-m3 #20)', async () => {
    let visible = false;
    const { registry, opened } = setup((_path, input) => ({ ...input, visible }));
    registry.subscribe('status.watch', { clientId: 'win_1' }, () => {}, undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(opened[0]?.input).toMatchObject({ clientId: 'win_1', visible: false });
    visible = true;
    registry.reopenAll();
    await vi.advanceTimersByTimeAsync(0);
    expect(opened[1]?.input).toMatchObject({ clientId: 'win_1', visible: true });
  });

  it('L30 AC 34: acks within 250 ms of an applied frame', async () => {
    const { registry, acks, last } = setup();
    registry.subscribe('feed.changes', {}, () => {}, 0);
    await vi.advanceTimersByTimeAsync(0);
    last().stream.push(items(1));
    await vi.advanceTimersByTimeAsync(STREAM_TIMING.ackEveryMs - 1);
    expect(acks).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(acks).toEqual([expect.objectContaining({ cursor: 1 })]);
  });

  it('L30 AC 34: acks at once after 100 applied frames and on every heartbeat', async () => {
    const { registry, acks, last } = setup();
    registry.subscribe('feed.changes', {}, () => {}, 0);
    await vi.advanceTimersByTimeAsync(0);
    for (let cursor = 1; cursor <= STREAM_TIMING.ackEveryFrames; cursor += 1) {
      last().stream.push(items(cursor));
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(acks.map((ack) => ack.cursor)).toEqual([100]);
    last().stream.push({ type: 'heartbeat', at: new Date(0).toISOString() });
    await vi.advanceTimersByTimeAsync(0);
    expect(acks.map((ack) => ack.cursor)).toEqual([100, 100]);
  });

  it('L30 AC 34: a blocked apply step sends no ack; lagged re-subscribes from resumeAfter within 100 ms', async () => {
    const { registry, acks, opened, last } = setup();
    let unblock = () => {};
    const blocked = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    const applied: number[] = [];
    registry.subscribe(
      'feed.changes',
      {},
      async (frame) => {
        if (frame.type !== 'items') return;
        await blocked;
        applied.push(frame.cursor as number);
      },
      0,
    );
    await vi.advanceTimersByTimeAsync(0);
    const first = last().stream;
    first.push(items(1));
    first.push({ type: 'lagged', resumeAfter: 0 });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(acks).toHaveLength(0);
    unblock();
    await vi.advanceTimersByTimeAsync(100);
    expect(applied).toEqual([1]);
    expect(opened).toHaveLength(2);
    expect(opened[1]?.input['after']).toBe(0);
  });

  it('resumes from the last cursor after a reconnect and shares one stream per input', async () => {
    const { registry, opened, last } = setup();
    const offA = registry.subscribe('feed.changes', {}, () => {}, 5);
    const offB = registry.subscribe('feed.changes', {}, () => {}, 5);
    await vi.advanceTimersByTimeAsync(0);
    expect(opened).toHaveLength(1);
    expect(opened[0]?.input['after']).toBe(5);
    last().stream.push(items(9));
    await vi.advanceTimersByTimeAsync(0);
    registry.dropAll();
    registry.reopenAll();
    await vi.advanceTimersByTimeAsync(0);
    expect(opened).toHaveLength(2);
    expect(opened[1]?.input['after']).toBe(9);
    offA();
    offB();
  });

  it('closes 10 s after the last subscriber leaves, not before', async () => {
    const { registry, opened } = setup();
    const off = registry.subscribe('feed.changes', {}, () => {}, 0);
    await vi.advanceTimersByTimeAsync(0);
    off();
    await vi.advanceTimersByTimeAsync(STREAM_TIMING.closeAfterMs - 1);
    registry.subscribe('feed.changes', {}, () => {}, 0);
    await vi.advanceTimersByTimeAsync(STREAM_TIMING.closeAfterMs * 2);
    expect(opened).toHaveLength(1);
  });

  it('re-opens a stream that sent nothing for 45 s', async () => {
    const { registry, opened } = setup();
    registry.subscribe('feed.changes', {}, () => {}, 0);
    await vi.advanceTimersByTimeAsync(STREAM_TIMING.deadAfterMs + 1);
    expect(opened).toHaveLength(2);
  });
});

describe('mock feed credit (L01 §5.7, L30 §5.2)', () => {
  it('L30 AC 34: sends at most 2 000 unacknowledged items, then resync; acknowledged items free credit', async () => {
    const core = createMockCore({ params: new URLSearchParams('live=off') });
    for (let i = 0; i < 3_000; i += 1) core.kernel.change('agents', `agt_${i}`);
    const stalled = core.feed.changes({ after: 0, streamId: 'stalled-01' });
    let sent = 0;
    let last: MockFeedFrame | undefined;
    for (;;) {
      const next = await stalled.next();
      if (next.done) break;
      last = next.value;
      if (last.type === 'items') sent += last.items.length;
      if (last.type === 'resync') break;
    }
    expect(sent).toBeLessThanOrEqual(MOCK_FEED_LIMITS.bufferItems);
    expect(last?.type).toBe('resync');

    const acked = core.feed.changes({ after: 0, streamId: 'acked-0001' });
    let cursor = 0;
    while (cursor < 3_000) {
      const next = await acked.next();
      if (next.done || next.value.type !== 'items') throw new Error('expected items');
      cursor = next.value.cursor;
      core.feed.ack('acked-0001', cursor);
    }
    expect(cursor).toBe(3_000);
    await acked.return();
  });
});
