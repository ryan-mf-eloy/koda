import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/websocket';
import type { KodaClient } from '@koda/contracts/rpc';
import { GuardedLink } from './guarded-link';
import { Emitter, realTimers, type LinkEvent, type Timers, type Transport } from './types';

/** What the dev server's `kodaAttach()` plugin answers on `/__koda/attach` (L30 §5.1 rule 2). */
export interface AttachInfo {
  url: string;
  token: string;
}

/** Reconnect backoff of L30 §4.1: 0.5, 1, 2, 4, 8, 15 s (cap), ±20 % jitter. */
export const WS_BACKOFF_MS = [500, 1_000, 2_000, 4_000, 8_000, 15_000] as const;

export function backoffDelay(attempt: number, random: () => number): number {
  const base = WS_BACKOFF_MS[Math.min(attempt, WS_BACKOFF_MS.length - 1)] ?? 15_000;
  return Math.round(base * (0.8 + 0.4 * random()));
}

/**
 * First message on a dev-attach socket: the token (L01 §5.13, "presented in the first message";
 * never in a URL). The envelope is this package's assumption until P1's listener fixes it.
 */
export function devAttachAuthMessage(token: string): string {
  return JSON.stringify({ type: 'auth', token });
}

type SocketLike = Pick<
  WebSocket,
  'addEventListener' | 'removeEventListener' | 'send' | 'readyState' | 'close'
>;

export interface WsTransportOptions {
  /** Fetches the attach info; resolves `undefined` when the endpoint is not there (403, 404). */
  attachInfo: () => Promise<AttachInfo | undefined>;
  openSocket: (url: string) => SocketLike;
  timers?: Timers;
  random?: () => number;
  /** Subscribes to "the page became visible" (reconnect at once). */
  onVisible?: (listener: () => void) => () => void;
}

/**
 * The web target's `ws` transport for `?core=attach` (L30 §5.1): a loopback dev-attach Core over
 * WebSocket (L01 §5.13). Closes 4401/4403 are final (`unpaired`); any other close reconnects with
 * backoff, fetching a fresh token each time (the Core rotates it when a connection closes).
 */
export function createWsTransport(options: WsTransportOptions): Transport {
  const timers = options.timers ?? realTimers;
  const random = options.random ?? Math.random;
  const link = new GuardedLink(timers);
  const events = new Emitter<LinkEvent>();
  let socket: SocketLike | undefined;
  let attempt = 0;
  let retryTimer: unknown;
  let stopped = false;
  let connecting = false;

  const schedule = () => {
    if (stopped || retryTimer !== undefined) return;
    retryTimer = timers.setTimeout(
      () => {
        retryTimer = undefined;
        void connect();
      },
      backoffDelay(attempt, random),
    );
    attempt += 1;
  };

  const connect = async () => {
    if (stopped || connecting || socket) return;
    connecting = true;
    let info: AttachInfo | undefined;
    try {
      info = await options.attachInfo();
    } catch {
      info = undefined;
    }
    connecting = false;
    if (stopped) return;
    if (!info) {
      events.emit({ type: 'refused', reason: 'unavailable' });
      return;
    }
    const ws = options.openSocket(info.url);
    socket = ws;
    const token = info.token;
    ws.addEventListener('open', () => {
      ws.send(devAttachAuthMessage(token));
      attempt = 0;
      link.attach(new RPCLink({ websocket: ws }));
      events.emit({ type: 'open' });
    });
    ws.addEventListener('close', (event) => {
      if (socket !== ws) return;
      socket = undefined;
      const wasOpen = link.isOpen();
      if (wasOpen) events.emit({ type: 'close' });
      link.detach();
      const code = (event as CloseEvent).code;
      if (code === 4401 || code === 4403) {
        events.emit({ type: 'refused', reason: 'unpaired' });
        return;
      }
      schedule();
    });
  };

  const stopVisible = options.onVisible?.(() => {
    if (socket || stopped) return;
    if (retryTimer !== undefined) timers.clearTimeout(retryTimer);
    retryTimer = undefined;
    void connect();
  });

  void connect();

  return {
    kind: 'ws',
    client: createORPCClient(link) as KodaClient,
    onLink: (listener) => events.on(listener),
    isOpen: () => link.isOpen(),
    reconnect: () => {
      if (retryTimer !== undefined) timers.clearTimeout(retryTimer);
      retryTimer = undefined;
      if (!socket) void connect();
    },
    dispose: () => {
      stopped = true;
      stopVisible?.();
      if (retryTimer !== undefined) timers.clearTimeout(retryTimer);
      socket?.close();
      link.detach();
    },
  };
}

/** Browser wiring of the dev-attach transport. */
export function browserWsOptions(): WsTransportOptions {
  return {
    attachInfo: async () => {
      const response = await fetch('/__koda/attach', { credentials: 'same-origin' });
      if (!response.ok) return undefined;
      const body = (await response.json()) as Partial<AttachInfo>;
      return typeof body.url === 'string' && typeof body.token === 'string'
        ? { url: body.url, token: body.token }
        : undefined;
    },
    openSocket: (url) => new WebSocket(url),
    onVisible: (listener) => {
      const handler = () => {
        if (document.visibilityState === 'visible') listener();
      };
      document.addEventListener('visibilitychange', handler);
      return () => document.removeEventListener('visibilitychange', handler);
    },
  };
}
