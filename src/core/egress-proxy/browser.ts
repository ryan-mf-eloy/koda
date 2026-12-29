import { timingSafeEqual } from 'node:crypto';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import type { Logger } from '../kernel';
import { judgeAddress } from './browser-address';
import { httpResponse, parseAuthority } from './http-head';
import type {
  BrowserDialer,
  BrowserEgress,
  BrowserEgressEvents,
  BrowserListener,
  TokenSource,
} from './ports';

/**
 * The way out of one browser (L23 §5.1, L09 §5.11). A browser takes no credentials in an address, so
 * each context has a server of its own and answers 407. The name is resolved here, every address is
 * judged and the connection goes to a judged address, so a name that changes its answer gains
 * nothing.
 *
 * Plain HTTP is taken apart and sent again by Node. A raw pipe would hand the credentials of a
 * second request on the same connection to the site.
 */
export interface BrowserEgressDeps {
  dialer: BrowserDialer;
  events: BrowserEgressEvents;
  killEngaged(): boolean;
  /** The ports Koda listens on. They are refused before `allowPrivate`. */
  ownPorts(): readonly number[] | Promise<readonly number[]>;
  /** The addresses of the interfaces of this computer. */
  ownAddresses(): ReadonlySet<string>;
  token: TokenSource;
  logger: Logger;
}

const USER = 'koda';
/** A page can invent names without end. After this many, a refusal is no longer stored. */
const MAX_RECORDED = 200;
const HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

type Refusal = 'blocked' | 'unreachable';
type Route = { to: Duplex } | { refused: Refusal };

function kept(message: IncomingMessage, drop: readonly string[] = []): string[] {
  const named = (message.headers.connection ?? '').split(',').map((x) => x.trim().toLowerCase());
  const out: string[] = [];
  for (let i = 0; i + 1 < message.rawHeaders.length; i += 2) {
    const name = message.rawHeaders[i] ?? '';
    const key = name.toLowerCase();
    if (HOP_HEADERS.has(key) || named.includes(key) || drop.includes(key)) continue;
    out.push(name, message.rawHeaders[i + 1] ?? '');
  }
  return out;
}

export function createBrowserEgress(deps: BrowserEgressDeps): BrowserEgress {
  return { openBrowser: (input) => openBrowser(deps, input) };
}

async function openBrowser(
  deps: BrowserEgressDeps,
  input: Parameters<BrowserEgress['openBrowser']>[0],
): Promise<BrowserListener> {
  const password = deps.token();
  const expected = Buffer.from(`Basic ${Buffer.from(`${USER}:${password}`).toString('base64')}`);
  const listeners = new Set<(blocked: { host: string; port: number }) => void>();
  const recorded = new Set<string>();
  const sockets = new Set<Duplex>();
  let closed = false;

  const known = (message: IncomingMessage) => {
    const given = Buffer.from(message.headers['proxy-authorization'] ?? '');
    return given.length === expected.length && timingSafeEqual(given, expected);
  };
  const refuse = (host: string, port: number, reason: 'ssrf' | 'killed'): Route => {
    if (!recorded.has(host) && recorded.size < MAX_RECORDED) {
      recorded.add(host);
      deps.events.blocked({ host, contextId: input.contextId, reason });
    }
    for (const listener of listeners) listener({ host, port });
    return { refused: 'blocked' };
  };
  const keep = <T extends Duplex>(socket: T): T => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    return socket;
  };

  async function route(host: string, port: number): Promise<Route> {
    if (deps.killEngaged()) return refuse(host, port, 'killed');
    let addresses: readonly string[];
    try {
      addresses = await deps.dialer.resolve(host);
    } catch {
      return { refused: 'unreachable' };
    }
    if (addresses.length === 0) return { refused: 'unreachable' };
    const own = deps.ownAddresses();
    for (const address of addresses) {
      const judged = judgeAddress(address, own);
      if (judged.kind === 'open') continue;
      if (judged.kind === 'never') return refuse(host, port, 'ssrf');
      if (judged.local && (await deps.ownPorts()).includes(port)) return refuse(host, port, 'ssrf');
      if (!input.allowPrivate({ host, address, port })) return refuse(host, port, 'ssrf');
    }
    for (const address of addresses) {
      const to = await deps.dialer.connect(address, port).catch(() => null);
      if (!to) continue;
      if (closed || deps.killEngaged()) {
        to.destroy();
        return { refused: 'unreachable' };
      }
      return { to: keep(to) };
    }
    return { refused: 'unreachable' };
  }

  async function forward(message: IncomingMessage, answer: ServerResponse) {
    const plain = (status: 400 | 403 | 407 | 502, headers: Record<string, string> = {}) =>
      answer.writeHead(status, { ...headers, connection: 'close' }).end();
    if (!known(message)) return plain(407, { 'proxy-authenticate': 'Basic realm="koda"' });
    const url = URL.parse(message.url ?? '');
    const target = url?.protocol === 'http:' ? parseAuthority(url.host, 80) : null;
    if (!url || !target) return plain(400);
    const out = await route(target.host, target.port);
    if ('refused' in out) return plain(out.refused === 'blocked' ? 403 : 502);
    const upstream = request({
      createConnection: () => out.to,
      method: message.method,
      path: `${url.pathname}${url.search}`,
      headers: ['Host', url.host, ...kept(message, ['host']), 'Connection', 'close'],
      maxHeaderSize: 256 * 1024,
    });
    upstream.once('response', (reply) => {
      answer.writeHead(reply.statusCode ?? 502, reply.statusMessage, kept(reply));
      reply.once('error', () => answer.destroy());
      reply.pipe(answer);
    });
    upstream.once('error', () => (answer.headersSent ? answer.destroy() : plain(502)));
    answer.once('close', () => upstream.destroy());
    message.pipe(upstream);
  }

  async function tunnel(message: IncomingMessage, client: Duplex, first: Buffer) {
    keep(client);
    if (!known(message)) return client.end(httpResponse(407, 'credentials_required'));
    const target = parseAuthority(message.url ?? '', null);
    if (!target) return client.end(httpResponse(400, 'bad_request'));
    const out = await route(target.host, target.port);
    if ('refused' in out)
      return client.end(
        out.refused === 'blocked'
          ? httpResponse(403, 'blocked')
          : httpResponse(502, 'upstream_unreachable'),
      );
    if (client.destroyed) return out.to.destroy();
    client.once('close', () => out.to.destroy());
    out.to.once('close', () => client.destroy());
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (first.length > 0) out.to.write(first);
    client.pipe(out.to).pipe(client);
  }

  const server = createServer({ maxHeaderSize: 256 * 1024, requestTimeout: 0 });
  server.on('connection', (socket: Socket) => keep(socket));
  server.on('request', (message, answer) => {
    forward(message, answer).catch(() => answer.destroy());
  });
  server.on('connect', (message, client, first) => {
    tunnel(message, client, first).catch(() => client.destroy());
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    port: (server.address() as AddressInfo).port,
    username: USER,
    password,
    onBlocked(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async close() {
      closed = true;
      listeners.clear();
      for (const socket of sockets) socket.destroy();
      if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
      deps.logger.debug('egress.browser_closed', { contextId: input.contextId });
    },
  };
}
