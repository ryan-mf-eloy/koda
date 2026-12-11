import type { StreamPath } from '../procedures';
import type { Timers } from '../transport/types';
import { stableJson } from './keys';

/** The L01 §3.4 frame union, as the renderer reads it. */
export type StreamFrame =
  | { type: 'items'; items: unknown[]; cursor: unknown }
  | { type: 'snapshot'; value: unknown; cursor: unknown }
  | { type: 'lagged'; resumeAfter: unknown }
  | { type: 'resync'; head: unknown }
  | { type: 'heartbeat'; at: string }
  | { type: 'end'; reason: string };

/** A subscriber hands each frame to its store; a returned promise means "not applied yet". */
export type FrameHandler = (frame: StreamFrame) => void | Promise<void>;

/** L30 §5.7 / L01 §5.7 numbers. */
export const STREAM_TIMING = {
  closeAfterMs: 10_000,
  ackEveryMs: 250,
  ackEveryFrames: 100,
  deadAfterMs: 45_000,
  laggedResubscribeMs: 0,
} as const;

/** Latest-value streams send no ack (L30 §5.7); `status.watch` joins at M3. */
const NO_ACK: ReadonlySet<string> = new Set(['status.watch']);

export interface StreamHost {
  timers: Timers;
  isReady(): boolean;
  newStreamId(): string;
  open(path: StreamPath, input: unknown, signal: AbortSignal): Promise<AsyncIterator<unknown>>;
  ack(streamId: string, cursor: unknown): void;
  /** Called on every frame received (connection `lastSeenAt`). */
  seen(): void;
}

interface Shared {
  key: string;
  path: StreamPath;
  input: Record<string, unknown>;
  handlers: Set<FrameHandler>;
  cursor: unknown;
  streamId: string | undefined;
  controller: AbortController | undefined;
  generation: number;
  closeTimer: unknown;
  watchdog: unknown;
  ackTimer: unknown;
  framesSinceAck: number;
  pendingAck: unknown;
  ended: boolean;
}

/**
 * Shared, ref-counted stream subscriptions (L30 §5.7): one server stream per
 * `(path, stableJson(input))`, closed 10 s after the last subscriber leaves, resumed with its last
 * cursor after a reconnect, re-subscribed from `resumeAfter` on `lagged`, and acknowledged with
 * `streams.ack` at most every 250 ms or 100 applied frames, and on every heartbeat.
 */
export class StreamRegistry {
  private readonly streams = new Map<string, Shared>();

  constructor(private readonly host: StreamHost) {}

  /** `initialCursor` is where a new shared stream starts (the feed: the boot's `changeSeqHead`). */
  subscribe(
    path: StreamPath,
    input: Record<string, unknown>,
    handler: FrameHandler,
    initialCursor?: unknown,
  ): () => void {
    const key = `${path}\u0000${stableJson(input)}`;
    let shared = this.streams.get(key);
    if (!shared) {
      shared = {
        key,
        path,
        input,
        handlers: new Set(),
        cursor: initialCursor ?? input['after'],
        streamId: undefined,
        controller: undefined,
        generation: 0,
        closeTimer: undefined,
        watchdog: undefined,
        ackTimer: undefined,
        framesSinceAck: 0,
        pendingAck: undefined,
        ended: false,
      };
      this.streams.set(key, shared);
    }
    const stream = shared;
    if (stream.closeTimer !== undefined) this.host.timers.clearTimeout(stream.closeTimer);
    stream.closeTimer = undefined;
    stream.handlers.add(handler);
    if (!stream.controller && this.host.isReady()) this.start(stream);
    return () => {
      stream.handlers.delete(handler);
      if (stream.handlers.size > 0) return;
      stream.closeTimer = this.host.timers.setTimeout(
        () => this.close(stream),
        STREAM_TIMING.closeAfterMs,
      );
    };
  }

  /** The cursor a stream resumes from (tests, resync). */
  cursorOf(path: StreamPath, input: Record<string, unknown>): unknown {
    return this.streams.get(`${path}\u0000${stableJson(input)}`)?.cursor;
  }

  /** Moves a stream's cursor (the feed after a resync or a rewound hello, L30 §5.5). */
  setCursor(path: StreamPath, input: Record<string, unknown>, cursor: unknown): void {
    const stream = this.streams.get(`${path}\u0000${stableJson(input)}`);
    if (stream) stream.cursor = cursor;
  }

  /** After hello: re-open every active stream with its cursor (L30 §5.5 step 3). */
  reopenAll(): void {
    for (const stream of this.streams.values()) {
      if (stream.handlers.size > 0 && !stream.ended) this.start(stream);
    }
  }

  /** The link dropped: forget the server side (the iterators already failed). */
  dropAll(): void {
    for (const stream of this.streams.values()) this.stop(stream);
  }

  private start(stream: Shared): void {
    this.stop(stream);
    const generation = ++stream.generation;
    const controller = new AbortController();
    stream.controller = controller;
    const streamId = this.host.newStreamId();
    stream.streamId = streamId;
    const input = {
      ...stream.input,
      streamId,
      ...(stream.cursor === undefined ? {} : { after: stream.cursor }),
    };
    this.armWatchdog(stream);
    void this.pump(stream, generation, input, controller.signal);
  }

  private async pump(
    stream: Shared,
    generation: number,
    input: unknown,
    signal: AbortSignal,
  ): Promise<void> {
    try {
      const iterator = await this.host.open(stream.path, input, signal);
      for (;;) {
        const next = await iterator.next();
        if (stream.generation !== generation) {
          await iterator.return?.();
          return;
        }
        if (next.done) return;
        this.host.seen();
        this.armWatchdog(stream);
        const frame = next.value as StreamFrame;
        await this.deliver(stream, frame);
        if (stream.generation !== generation) return;
        if (!this.afterFrame(stream, frame)) return;
      }
    } catch {
      // The link dropped (core.unavailable) or the stream was aborted; reopenAll resumes it.
    }
  }

  private async deliver(stream: Shared, frame: StreamFrame): Promise<void> {
    for (const handler of [...stream.handlers]) await handler(frame);
  }

  /** Cursor, ack and re-subscribe rules; false when the stream is over. */
  private afterFrame(stream: Shared, frame: StreamFrame): boolean {
    switch (frame.type) {
      case 'items':
      case 'snapshot':
        stream.cursor = frame.cursor;
        this.applied(stream, frame.cursor);
        return true;
      case 'heartbeat':
        this.flushAck(stream);
        return true;
      case 'lagged':
        stream.cursor = frame.resumeAfter;
        this.restartSoon(stream);
        return false;
      case 'resync':
        stream.cursor = frame.head;
        this.restartSoon(stream);
        return false;
      case 'end':
        stream.ended = frame.reason !== 'shutdown';
        this.stop(stream);
        return false;
    }
  }

  private restartSoon(stream: Shared): void {
    const generation = stream.generation;
    this.host.timers.setTimeout(() => {
      if (stream.generation === generation && stream.handlers.size > 0) this.start(stream);
    }, STREAM_TIMING.laggedResubscribeMs);
  }

  private applied(stream: Shared, cursor: unknown): void {
    if (NO_ACK.has(stream.path)) return;
    stream.pendingAck = cursor;
    stream.framesSinceAck += 1;
    if (stream.framesSinceAck >= STREAM_TIMING.ackEveryFrames) {
      this.flushAck(stream);
      return;
    }
    if (stream.ackTimer !== undefined) return;
    stream.ackTimer = this.host.timers.setTimeout(() => {
      stream.ackTimer = undefined;
      this.flushAck(stream);
    }, STREAM_TIMING.ackEveryMs);
  }

  private flushAck(stream: Shared): void {
    if (NO_ACK.has(stream.path) || !stream.streamId) return;
    if (stream.ackTimer !== undefined) this.host.timers.clearTimeout(stream.ackTimer);
    stream.ackTimer = undefined;
    const cursor = stream.pendingAck ?? stream.cursor;
    stream.framesSinceAck = 0;
    stream.pendingAck = undefined;
    if (cursor !== undefined) this.host.ack(stream.streamId, cursor);
  }

  private armWatchdog(stream: Shared): void {
    if (stream.watchdog !== undefined) this.host.timers.clearTimeout(stream.watchdog);
    const generation = stream.generation;
    stream.watchdog = this.host.timers.setTimeout(() => {
      stream.watchdog = undefined;
      // 45 s without a frame: a dead stream; re-open it (L30 §5.7).
      if (stream.generation === generation && this.host.isReady()) this.start(stream);
    }, STREAM_TIMING.deadAfterMs);
  }

  private stop(stream: Shared): void {
    stream.generation += 1;
    stream.controller?.abort();
    stream.controller = undefined;
    stream.streamId = undefined;
    for (const timer of [stream.watchdog, stream.ackTimer]) {
      if (timer !== undefined) this.host.timers.clearTimeout(timer);
    }
    stream.watchdog = undefined;
    stream.ackTimer = undefined;
    stream.framesSinceAck = 0;
  }

  private close(stream: Shared): void {
    stream.closeTimer = undefined;
    if (stream.handlers.size > 0) return;
    this.stop(stream);
    this.streams.delete(stream.key);
  }
}
