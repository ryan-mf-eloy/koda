import type { Clock, CancelTimer } from '../kernel';
const MiB = 1024 * 1024;
const RATE = 5 * MiB;
const FRAME = 64 * 1024;

/** Stay at a UTF-8 boundary even if the native read ended in the middle of a frame. */
export function intake(
  clock: Clock,
  pty: { pause(): void; resume(): void },
  emit: (data: string, parsed: () => void) => void,
) {
  let pending = '',
    paused = false,
    held = false,
    unread = 0,
    parsing = 0;
  let start = clock.now(),
    bytes = 0;
  let timer: CancelTimer | undefined, throttle: CancelTimer | undefined;
  function flow() {
    const high = held || !!throttle || unread >= 2 * MiB || parsing >= MiB;
    if (high && !paused) {
      paused = true;
      pty.pause();
    }
    if (!high && paused && unread < MiB / 2 && parsing < MiB / 2) {
      paused = false;
      pty.resume();
    }
  }
  function flush(force = true) {
    timer?.();
    timer = undefined;
    const data = Buffer.from(pending);
    let pos = 0;
    while (pos < data.length && (force || data.length - pos >= FRAME)) {
      let end = Math.min(data.length, pos + FRAME);
      while (end < data.length && ((data[end] ?? 0) & 0xc0) === 0x80) end--;
      const length = end - pos;
      unread += length;
      parsing += length;
      emit(data.toString('utf8', pos, end), () => {
        parsing -= length;
        flow();
      });
      pos = end;
    }
    pending = data.toString('utf8', pos);
    flow();
  }
  return {
    push(chunk: string) {
      const now = clock.now();
      if (now - start >= 1000) {
        start = now;
        bytes = 0;
      }
      bytes += Buffer.byteLength(chunk);
      if (bytes >= RATE && !throttle) {
        throttle = clock.setTimer(Math.max(1, start + 1000 - now), () => {
          throttle = undefined;
          start = clock.now();
          bytes = 0;
          flow();
        });
        flow();
      }
      pending += chunk;
      if (Buffer.byteLength(pending) >= FRAME) flush(false);
      if (pending && !timer) timer = clock.setTimer(16, flush);
    },
    ack(count: number) {
      unread = Math.max(0, unread - count);
      flow();
    },
    hold(value: boolean) {
      held = value;
      flow();
    },
    flush,
    dispose() {
      timer?.();
      throttle?.();
      held = true;
    },
  };
}
