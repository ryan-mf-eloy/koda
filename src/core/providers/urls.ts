import { KodaError } from '../kernel';

/**
 * The command half of L04 §7's URL policy for user base URLs (R100; breakdown §4.1 item 5).
 * provider-net re-checks every resolved address and pins the socket (the transport half); here a
 * URL is refused before it is stored:
 * - `provider.invalid_url`: not `http(s)`, userinfo, no host, or a host that is never allowed even
 *   when the user chose it — link-local (`169.254.0.0/16`, `fe80::/10`), `0.0.0.0/8`, the cloud
 *   metadata addresses, also in IPv4-mapped and NAT64 form (L03 §5.11 "never exempt");
 * - `provider.insecure_url`: a public `http` URL used with a key (`assertKeyAllowed`). `http` is
 *   fine for loopback, RFC 1918, `.local` and Tailscale `100.64.0.0/10` hosts.
 */

export type HostClass = 'loopback' | 'private' | 'public';

const METADATA_V4 = new Set(['100.100.100.200', '168.63.129.16']);
const METADATA_NAMES = new Set(['metadata.google.internal', 'metadata', 'instance-data']);
const METADATA_V6 = new Set(['fd00:ec2:0:0:0:0:0:254']);

function v4Octets(host: string): number[] | undefined {
  const parts = host.split('.');
  if (parts.length !== 4) return undefined;
  const octets = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return octets.every((o) => o >= 0 && o <= 255) ? octets : undefined;
}

/**
 * Eight 16-bit groups of an IPv6 literal (no brackets), or undefined. `URL` already writes an
 * embedded IPv4 in hex (`::ffff:7f00:1`); any other form is not parsed and so refused.
 */
function v6Groups(host: string): number[] | undefined {
  if (!/^[0-9a-f:]+$/.test(host) || host.split('::').length > 2) return undefined;
  const [head = '', rest] = host.split('::');
  const parse = (s: string) => (s === '' ? [] : s.split(':').map((g) => parseInt(g, 16)));
  const a = parse(head);
  const b = rest === undefined ? [] : parse(rest);
  const fill = 8 - a.length - b.length;
  if ((rest === undefined && fill !== 0) || fill < 0) return undefined;
  const groups = [...a, ...Array<number>(fill).fill(0), ...b];
  return groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : undefined;
}

function classifyV4(o: number[]): HostClass | 'never' {
  const [a = 0, b = 0] = o;
  const text = o.join('.');
  if (a === 0 || (a === 169 && b === 254) || METADATA_V4.has(text)) return 'never';
  if (a === 127) return 'loopback';
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'private';
  if (a === 100 && b >= 64 && b <= 127) return 'private';
  return 'public';
}

function classifyV6(g: number[]): HostClass | 'never' {
  const embedded = (hi: number, lo: number) => [hi >> 8, hi & 0xff, lo >> 8, lo & 0xff];
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = g;
  if (g.every((x) => x === 0)) return 'never';
  if (g.slice(0, 7).every((x) => x === 0) && g7 === 1) return 'loopback';
  if ((g0 & 0xffc0) === 0xfe80) return 'never';
  if (METADATA_V6.has(g.map((x) => x.toString(16)).join(':'))) return 'never';
  // IPv4-mapped (::ffff:a.b.c.d) and NAT64 (64:ff9b::a.b.c.d): the embedded address decides.
  const mapped = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff;
  const nat64 = g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0;
  if (mapped || nat64) return classifyV4(embedded(g6, g7));
  return 'public';
}

/** The class of a URL host (`hostname` as `URL` gives it: IPv6 in brackets). */
export function classifyHost(hostname: string): HostClass | 'never' {
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  const v4 = v4Octets(host);
  if (v4) return classifyV4(v4);
  const v6 = v6Groups(host);
  if (v6) return classifyV6(v6);
  if (host.includes(':')) return 'never';
  if (METADATA_NAMES.has(host)) return 'never';
  if (host === 'localhost' || host.endsWith('.localhost')) return 'loopback';
  if (host.endsWith('.local')) return 'private';
  return 'public';
}

export interface CheckedUrl {
  /** The URL as stored (trailing slash removed). */
  url: string;
  origin: string;
  hostClass: HostClass;
  secure: boolean;
}

/** Parses and checks a user base URL; fails `provider.invalid_url`. */
export function checkBaseUrl(raw: string): CheckedUrl {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new KodaError('provider.invalid_url');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new KodaError('provider.invalid_url', { detail: 'scheme' });
  }
  if (url.username !== '' || url.password !== '') {
    throw new KodaError('provider.invalid_url', { detail: 'userinfo' });
  }
  if (url.hostname === '' || url.search !== '' || url.hash !== '') {
    throw new KodaError('provider.invalid_url', { detail: 'host' });
  }
  const hostClass = classifyHost(url.hostname);
  if (hostClass === 'never') throw new KodaError('provider.invalid_url', { detail: 'address' });
  const text = url.toString().replace(/\/+$/, '');
  return { url: text, origin: url.origin, hostClass, secure: url.protocol === 'https:' };
}

/** A key may be sent to `baseUrl` (L04 §7): refuses a public `http` URL (`provider.insecure_url`). */
export function assertKeyAllowed(baseUrl: string): void {
  const checked = checkBaseUrl(baseUrl);
  if (!checked.secure && checked.hostClass === 'public') {
    throw new KodaError('provider.insecure_url');
  }
}
