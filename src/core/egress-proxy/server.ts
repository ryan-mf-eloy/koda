import { createServer, type Server, type Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import type { Logger } from '../kernel';
import { httpResponse, normaliseHost, parseProxyHead } from './http-head';
import type {
  EgressApprovals,
  EgressDialer,
  EgressEvents,
  EgressListener,
  EgressPolicy,
  EgressProxy,
  TokenSource,
} from './ports';
import { createReader } from './reader';
import { readSocksRequest, socksReply } from './socks';

/**
 * The egress proxy (L09 §5.11): one loopback server speaking HTTP (`CONNECT` and absolute-form
 * plain HTTP) and SOCKS5 on the same port. Each process group gets its own listener — a random
 * 128-bit token carried as the proxy credentials (`koda:<token>`) — so every connection is tied
 * to one run and one group: G's policy decides it, a refusal is recorded once per host
 * (`egress.blocked`, `blocked_hosts`) and raises one `egress` approval through A, and an allowed
 * connection marks the group as having reached the network (shell taint, L08 AC 24). A connection
 * without valid credentials is refused before anything else is read.
 */

export interface EgressProxyDeps {
  policy: EgressPolicy;
  approvals: EgressApprovals;
  events: EgressEvents;
  dialer: EgressDialer;
  token: TokenSource;
  logger: Logger;
}

interface ListenerState {
  token: string;
  scope: { runId: string; agentId: string; stepId: string | null } | { hosts: ReadonlySet<string> };
  connected: boolean;
  blocked: string[];
  closed: boolean;
  sockets: Set<Socket | Duplex>;
}

/** Idle limit before a client has finished its request (head or SOCKS handshake). */
const HANDSHAKE_IDLE_MS = 10_000;

export function createEgressProxy(deps: EgressProxyDeps): EgressProxy {
  const listeners = new Map<string, ListenerState>();
  let server: Server | null = null;
  let starting: Promise<number> | null = null;

  const port = (): Promise<number> => {
    if (server) {
      const address = server.address();
      if (address && typeof address === 'object') return Promise.resolve(address.port);
    }
    starting ??= new Promise<number>((resolve, reject) => {
      const next = createServer((socket) => {
        handle(socket).catch(() => socket.destroy());
      });
      next.once('error', reject);
      next.listen(0, '127.0.0.1', () => {
        server = next;
        const address = next.address();
        resolve(address && typeof address === 'object' ? address.port : 0);
      });
    });
    return starting;
  };

  const lookup = (token: string | null): ListenerState | null => {
    const state = token ? listeners.get(token) : undefined;
    return state && !state.closed ? state : null;
  };

  /** Decides a destination for a listener; records and escalates a refusal. */
  const admit = (state: ListenerState, host: string, targetPort: number): boolean => {
    const { scope } = state;
    if ('hosts' in scope) {
      if (!deps.policy.killEngaged?.() && scope.hosts.has(host)) return true;
      if (!state.blocked.includes(host)) state.blocked.push(host);
      return false;
    }
    const decision = deps.policy.decide({
      runId: scope.runId,
      agentId: scope.agentId,
      host,
      port: targetPort,
    });
    if (decision.allow) return true;
    if (!state.blocked.includes(host)) {
      state.blocked.push(host);
      deps.events.blocked({
        host,
        runId: scope.runId,
        agentId: scope.agentId,
        reason: decision.reason,
      });
      if (decision.reason !== 'killed') {
        deps.approvals.raise({
          runId: scope.runId,
          agentId: scope.agentId,
          stepId: scope.stepId,
          host,
          hostClass: decision.hostClass,
        });
      }
    }
    return false;
  };

  const tunnel = async (
    state: ListenerState,
    client: Socket,
    host: string,
    targetPort: number,
    onOpen: () => Buffer,
  ): Promise<boolean> => {
    let upstream: Duplex;
    try {
      upstream = await deps.dialer.connect(host, targetPort);
    } catch {
      return false;
    }
    if (state.closed) {
      upstream.destroy();
      return false;
    }
    state.connected = true;
    state.sockets.add(upstream);
    upstream.once('close', () => state.sockets.delete(upstream));
    upstream.on('error', () => client.destroy());
    client.on('error', () => upstream.destroy());
    client.setTimeout(0);
    const first = onOpen();
    if (first.length > 0) upstream.write(first);
    client.pipe(upstream);
    upstream.pipe(client);
    client.resume();
    return true;
  };

  async function handle(client: Socket): Promise<void> {
    client.setTimeout(HANDSHAKE_IDLE_MS, () => client.destroy());
    client.on('error', () => client.destroy());
    const reader = createReader(client);
    const first = await reader.peek();
    if (first === null) return void client.destroy();
    if (first === 0x05) {
      const outcome = await readSocksRequest(reader, (bytes) => client.write(bytes));
      if (outcome.kind === 'refused') {
        if (outcome.reply) client.end(outcome.reply);
        else client.destroy();
        return;
      }
      const state = lookup(outcome.token);
      if (!state) return void client.end(socksReply(0x02));
      state.sockets.add(client);
      client.once('close', () => state.sockets.delete(client));
      if (!admit(state, outcome.host, outcome.port)) return void client.end(socksReply(0x02));
      const ok = await tunnel(state, client, outcome.host, outcome.port, () => {
        client.write(socksReply(0x00));
        return reader.rest();
      });
      if (!ok) client.end(socksReply(0x05));
      return;
    }
    const head = await reader.head();
    const request = head ? parseProxyHead(head.toString('latin1')) : null;
    if (!request) return void client.end(httpResponse(400, 'bad_request'));
    const state = lookup(request.token);
    if (!state) return void client.end(httpResponse(407, 'credentials_required'));
    state.sockets.add(client);
    client.once('close', () => state.sockets.delete(client));
    if (!admit(state, request.host, request.port)) {
      return void client.end(httpResponse(403, `blocked ${request.host}`));
    }
    const ok = await tunnel(state, client, request.host, request.port, () => {
      const leftover = reader.rest();
      if (request.upstreamHead === null) {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        return leftover;
      }
      return Buffer.concat([Buffer.from(request.upstreamHead, 'latin1'), leftover]);
    });
    if (!ok) client.end(httpResponse(502, 'upstream_unreachable'));
  }

  async function listen(scope: ListenerState['scope']) {
    const listenPort = await port();
    const token = deps.token();
    const state: ListenerState = {
      token,
      scope,
      connected: false,
      blocked: [],
      closed: false,
      sockets: new Set(),
    };
    listeners.set(token, state);
    const listener: EgressListener = {
      port: listenPort,
      proxyUrl: `http://koda:${token}@127.0.0.1:${listenPort}`,
      connected: () => state.connected,
      blockedHosts: () => [...state.blocked],
      close() {
        state.closed = true;
        listeners.delete(token);
        for (const socket of state.sockets) socket.destroy();
        state.sockets.clear();
        return Promise.resolve();
      },
    };
    return listener;
  }
  return {
    port,
    open: ({ runId, agentId, stepId }) => listen({ runId, agentId, stepId: stepId ?? null }),
    openMcp: ({ hosts }) =>
      listen({ hosts: new Set(hosts.map(normaliseHost).filter((name) => name !== null)) }),
    async close() {
      for (const state of listeners.values()) {
        state.closed = true;
        for (const socket of state.sockets) socket.destroy();
      }
      listeners.clear();
      const current = server;
      server = null;
      starting = null;
      if (current) await new Promise<void>((resolve) => current.close(() => resolve()));
      deps.logger.debug('egress.closed', {});
    },
  };
}
