import { isIP } from 'node:net';

/**
 * The HTTP proxy side of the listener (L09 §5.11): a `CONNECT host:port` tunnel or a plain-HTTP
 * request in absolute form. Pure parsing; the server owns the sockets.
 */

export interface ProxyRequest {
  method: string;
  /** `CONNECT`: the authority; otherwise the absolute URL as sent. */
  target: string;
  host: string;
  port: number;
  /** The token of `Proxy-Authorization: Basic koda:<token>`, `null` when absent or malformed. */
  token: string | null;
  /** Plain HTTP only: the head to send upstream (origin form, proxy headers removed). */
  upstreamHead: string | null;
}

const PROXY_USER = 'koda';
/** Removed before forwarding; `host` is set again from the request's own authority. */
const HOP_HEADERS = new Set([
  'proxy-authorization',
  'proxy-connection',
  'connection',
  'keep-alive',
  'host',
]);

const LABEL = /^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/;

/**
 * A destination the policy may compare: an IP literal, or a DNS name of letters, digits, `-` and
 * `_` labels (one trailing dot dropped). NUL, `%`, spaces and other bytes never reach the policy or
 * the resolver (adv-m3 guardrails #20). Returns the normalised name, or `null`.
 */
export function normaliseHost(raw: string): string | null {
  const host = raw.toLowerCase().replace(/\.$/, '');
  if (isIP(host) !== 0) return host;
  if (host.length === 0 || host.length > 253) return null;
  return host.split('.').every((label) => LABEL.test(label)) ? host : null;
}

export function parseProxyHead(head: string): ProxyRequest | null {
  const lines = head.split('\r\n');
  const requestLine = /^([A-Z]+) (\S+) HTTP\/1\.[01]$/.exec(lines[0] ?? '');
  if (!requestLine) return null;
  const method = requestLine[1] ?? '';
  const target = requestLine[2] ?? '';
  const headers: [string, string][] = [];
  for (const line of lines.slice(1)) {
    if (line === '') continue;
    const colon = line.indexOf(':');
    if (colon <= 0) return null;
    headers.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
  }
  const auth = headers.find(([name]) => name.toLowerCase() === 'proxy-authorization')?.[1];
  const token = auth === undefined ? null : basicToken(auth);

  if (method === 'CONNECT') {
    const authority = parseAuthority(target, null);
    return authority ? { method, target, ...authority, token, upstreamHead: null } : null;
  }
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' || url.username || url.password) return null;
  const authority = parseAuthority(url.host, 80);
  if (!authority) return null;
  const kept = headers.filter(([name]) => !HOP_HEADERS.has(name.toLowerCase()));
  // The upstream sees the authority the policy allowed, never the client's own `Host` (which
  // could front another site on the same CDN; adv-m3 guardrails #20).
  const upstreamHead =
    `${method} ${url.pathname}${url.search} HTTP/1.1\r\n` +
    `Host: ${url.host}\r\n` +
    kept.map(([name, value]) => `${name}: ${value}\r\n`).join('') +
    'Connection: close\r\n\r\n';
  return { method, target, ...authority, token, upstreamHead };
}

/** `host:port` (IPv6 in brackets); the default port when none is given and one is allowed. */
export function parseAuthority(
  authority: string,
  defaultPort: number | null,
): { host: string; port: number } | null {
  const match = /^(\[[0-9a-fA-F:.]+\]|[^:[\]/\s]+)(?::(\d{1,5}))?$/.exec(authority);
  if (!match) return null;
  const host = normaliseHost((match[1] ?? '').replace(/^\[|\]$/g, ''));
  const port = match[2] === undefined ? defaultPort : Number(match[2]);
  if (port === null || !Number.isInteger(port) || port < 1 || port > 65_535 || !host) return null;
  return { host, port };
}

function basicToken(value: string): string | null {
  const match = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(value);
  if (!match) return null;
  const decoded = Buffer.from(match[1] ?? '', 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  if (colon < 0 || decoded.slice(0, colon) !== PROXY_USER) return null;
  return decoded.slice(colon + 1) || null;
}

export function httpResponse(status: 407 | 403 | 400 | 502, reason: string): string {
  const text = {
    407: 'Proxy Authentication Required',
    403: 'Forbidden',
    400: 'Bad Request',
    502: 'Bad Gateway',
  }[status];
  const body = `${reason}\n`;
  const extra =
    status === 407
      ? 'Proxy-Authenticate: Basic realm="koda"\r\n'
      : status === 403
        ? 'X-Proxy-Error: blocked-by-koda\r\n'
        : '';
  return (
    `HTTP/1.1 ${status} ${text}\r\n${extra}Content-Type: text/plain\r\n` +
    `Content-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`
  );
}
