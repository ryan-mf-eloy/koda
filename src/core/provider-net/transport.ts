import http, { type ClientRequest, type IncomingMessage } from 'node:http';
import https from 'node:https';
import type { Socket } from 'node:net';
import tls from 'node:tls';
import { KodaError } from '../kernel';
import type { PinnedTarget } from './egress';
import { isIpLiteral } from './ip';

/**
 * One HTTP exchange on a socket opened to the **checked address literal** (DNS pinning, L03 §5.11).
 * The host name travels only as the `Host` header and the TLS SNI / certificate name. With
 * `HTTPS_PROXY` set, an `https` target is reached through a `CONNECT` tunnel to the checked IP
 * literal (L03 §5.11 "Proxy", R100), so the proxy cannot pick another address either.
 */

export interface ProxyConfig {
  /** `HTTPS_PROXY` / `https_proxy` (an `http://` proxy URL). */
  httpsProxy?: string | undefined;
  /** `NO_PROXY` / `no_proxy`: comma-separated host suffixes, `*` for all. */
  noProxy?: string | undefined;
}

export interface RawRequest {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: Uint8Array | undefined;
  pinned: PinnedTarget;
}

export interface Transport {
  /** Sends the request; `onRequest` receives the live request so the caller can abort it. */
  send(raw: RawRequest, onRequest: (req: ClientRequest) => void): Promise<IncomingMessage>;
  close(): void;
}

function literal(address: string): string {
  return address.includes(':') ? `[${address}]` : address;
}

export function bypassesProxy(host: string, noProxy: string | undefined): boolean {
  if (noProxy === undefined || noProxy.trim() === '') return false;
  return noProxy
    .split(',')
    .map((entry) => entry.trim().toLowerCase().replace(/:\d+$/, ''))
    .filter((entry) => entry !== '')
    .some((entry) => {
      if (entry === '*') return true;
      const suffix = entry.startsWith('*.') ? entry.slice(1) : entry;
      const bare = suffix.startsWith('.') ? suffix.slice(1) : suffix;
      return host === bare || host.endsWith(`.${bare}`);
    });
}

function proxyFor(raw: RawRequest, config: ProxyConfig): URL | undefined {
  if (raw.url.protocol !== 'https:' || !config.httpsProxy) return undefined;
  if (raw.pinned.trust === 'discovery') return undefined;
  if (bypassesProxy(raw.pinned.host, config.noProxy)) return undefined;
  try {
    const proxy = new URL(config.httpsProxy);
    return proxy.protocol === 'http:' ? proxy : undefined;
  } catch {
    return undefined;
  }
}

/** Opens a `CONNECT` tunnel to `address:port` through `proxy`. */
export function connectTunnel(proxy: URL, address: string, port: number): Promise<Socket> {
  const target = `${literal(address)}:${port}`;
  const headers: Record<string, string> = { host: target };
  if (proxy.username !== '') {
    const user = `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`;
    headers['proxy-authorization'] = `Basic ${Buffer.from(user).toString('base64')}`;
  }
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: proxy.hostname,
      port: Number(proxy.port) || 80,
      method: 'CONNECT',
      path: target,
      headers,
      agent: false,
    });
    req.once('connect', (res: IncomingMessage, socket: Socket) => {
      if (res.statusCode === 200) resolve(socket);
      else {
        socket.destroy();
        reject(
          new KodaError('provider.unreachable', { detail: `proxy refused ${res.statusCode}` }),
        );
      }
    });
    req.once('error', () =>
      reject(new KodaError('provider.unreachable', { detail: 'proxy unreachable' })),
    );
    req.end();
  });
}

export function createTransport(proxy: ProxyConfig): Transport {
  const httpAgent = new http.Agent({ keepAlive: true });
  const httpsAgent = new https.Agent({ keepAlive: true });

  async function send(
    raw: RawRequest,
    onRequest: (req: ClientRequest) => void,
  ): Promise<IncomingMessage> {
    const isHttps = raw.url.protocol === 'https:';
    const port = Number(raw.url.port) || (isHttps ? 443 : 80);
    const servername = isIpLiteral(raw.pinned.host) ? undefined : raw.pinned.host;
    const headers: Record<string, string> = { ...raw.headers, host: raw.url.host };
    if (raw.body !== undefined) headers['content-length'] = String(raw.body.byteLength);
    const base = {
      method: raw.method,
      path: `${raw.url.pathname}${raw.url.search}`,
      headers,
      host: raw.pinned.address,
      port,
    };
    const via = proxyFor(raw, proxy);
    let req: ClientRequest;
    if (via) {
      const tunnel = await connectTunnel(via, raw.pinned.address, port);
      const secure = tls.connect({ socket: tunnel, ...(servername ? { servername } : {}) });
      req = http.request({ ...base, agent: false, createConnection: () => secure });
    } else if (isHttps) {
      req = https.request({ ...base, agent: httpsAgent, ...(servername ? { servername } : {}) });
    } else {
      req = http.request({ ...base, agent: httpAgent });
    }
    onRequest(req);
    return new Promise((resolve, reject) => {
      req.once('response', resolve);
      req.once('error', reject);
      if (raw.body !== undefined) req.end(raw.body);
      else req.end();
    });
  }

  return {
    send,
    close() {
      httpAgent.destroy();
      httpsAgent.destroy();
    },
  };
}
