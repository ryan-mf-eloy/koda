// eslint-disable-next-line no-restricted-imports -- the egress proxy is the Core's loopback listener for sandboxed commands (L09 §5.11); NETWORK_FILES does not list core/egress-proxy yet (requested from the coordinator)
import type { Socket } from 'node:net';

/**
 * Reads the start of a client connection (an HTTP head, a SOCKS5 frame) without consuming what
 * follows: whatever arrives after the part a caller asked for is handed back with `rest()`, to
 * be written upstream once a tunnel exists. Bounded: a client that sends more than `limit`
 * bytes before its head is complete is refused.
 */
export interface ConnectionReader {
  /** The first byte without consuming it, `null` when the client went away. */
  peek(): Promise<number | null>;
  /** Resolves with exactly `n` bytes, or `null` when the client went away. */
  bytes(n: number): Promise<Buffer | null>;
  /** Resolves with the bytes up to and including `\r\n\r\n`, `null` when absent or too long. */
  head(): Promise<Buffer | null>;
  /** What arrived past what was read; stops listening. */
  rest(): Buffer;
}

export function createReader(socket: Socket, limit = 16 * 1024): ConnectionReader {
  let buffer = Buffer.alloc(0);
  let ended = false;
  let waiter: (() => void) | null = null;
  const onData = (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    waiter?.();
  };
  const onEnd = () => {
    ended = true;
    waiter?.();
  };
  socket.on('data', onData);
  socket.once('end', onEnd);
  socket.once('close', onEnd);

  const until = async (ready: () => number | null): Promise<Buffer | null> => {
    for (;;) {
      const size = ready();
      if (size !== null) {
        const out = buffer.subarray(0, size);
        buffer = buffer.subarray(size);
        return out;
      }
      if (ended || buffer.length > limit) return null;
      await new Promise<void>((resolve) => {
        waiter = resolve;
      });
      waiter = null;
    }
  };

  return {
    async peek() {
      const got = await until(() => (buffer.length >= 1 ? 0 : null));
      return got === null ? null : (buffer[0] ?? null);
    },
    bytes: (n) => until(() => (buffer.length >= n ? n : null)),
    head: () =>
      until(() => {
        const at = buffer.indexOf('\r\n\r\n');
        return at >= 0 && at + 4 <= limit ? at + 4 : null;
      }),
    rest() {
      socket.off('data', onData);
      socket.pause();
      const out = buffer;
      buffer = Buffer.alloc(0);
      return out;
    },
  };
}
