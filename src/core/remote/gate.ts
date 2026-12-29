import type { IncomingMessage } from 'node:http';
import type { Address } from './addresses';
import { isLoopback, sourceOf } from './source';

/**
 * The checks before a WebSocket exists (L24 §5.3, §5.7), in this order: the address of the peer,
 * `Host`, method and path, `Origin`, and the block of the source. Each one answers with its number
 * and no word more. The handshake, the device and its scopes come after it, in `greeting.ts` and the
 * API.
 */

export interface GateRules {
  address: Address;
  /** Only `lan` has guests from outside. Elsewhere a peer of another machine is a mistake. */
  outside: boolean;
  /** `tunnel` only. */
  clientHeader: string | null;
  blocked(source: string | null): boolean;
}
export type Verdict =
  { refuse: 400 | 403 | 404 | 405 | 421 | 429 } | { file: string } | { upgrade: string | null };

type Asked = Pick<IncomingMessage, 'method' | 'url' | 'headers' | 'rawHeaders'> & {
  socket: { remoteAddress?: string | undefined };
};

function once(request: Asked, name: string): string | undefined {
  const values = request.rawHeaders.filter(
    (_, at, all) => at % 2 === 1 && all[at - 1]?.toLowerCase() === name,
  );
  return values.length === 1 ? values[0] : undefined;
}

export function judge(request: Asked, upgrade: boolean, rules: GateRules): Verdict {
  const peer = request.socket.remoteAddress;
  if (!rules.outside && !isLoopback(peer)) return { refuse: 403 };

  const host = once(request, 'host')?.toLowerCase();
  if (host === undefined || !rules.address.hosts.includes(host)) return { refuse: 421 };

  const target = request.url ?? '';
  const path = target.split(/[?#]/, 1)[0] ?? '';
  if (!upgrade) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return { refuse: 405 };
    return path.startsWith('/') && path !== '/rpc' ? { file: path } : { refuse: 404 };
  }
  if (request.method !== 'GET') return { refuse: 405 };
  if (target !== '/rpc') return { refuse: 404 };
  if (request.headers.upgrade?.toLowerCase() !== 'websocket') return { refuse: 400 };

  if (once(request, 'origin') !== rules.address.origin) return { refuse: 403 };

  const header = rules.clientHeader?.toLowerCase();
  const said = header === undefined ? undefined : request.headers[header];
  const source = sourceOf(peer, {
    configured: header !== undefined,
    value: Array.isArray(said) ? said.join(',') : said,
  });
  return rules.blocked(source) ? { refuse: 429 } : { upgrade: source };
}
