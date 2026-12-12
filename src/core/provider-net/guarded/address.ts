import { KodaError } from '../../kernel';
import type { HostResolver } from '../egress';
import { METADATA_HOSTNAMES, bareHost, classifyAddress } from '../ip';
import type { ConsumerPolicy, GuardedConsumer } from './consumers';

/**
 * The fixed address rules of `net.guardedFetch` (L03 §5.11): `http`/`https` only, no userinfo, a
 * consumer port, every A/AAAA answer global unicast (an IPv6 form embedding a refused IPv4 is
 * refused, `ip.ts`), metadata names refused before DNS. The one exception is the `web-fetch`
 * loopback rule: a loopback port held by the same session on the local target, never a Koda port.
 */

/** Ports with a listener owned by one session (its shell jobs and terminals; T's Workspace). */
export interface SessionPorts {
  forSession(sessionId: string): Promise<readonly number[]>;
}

/** Ports Koda itself listens on (remote server, dev attach, OAuth redirect listeners). */
export interface KodaPorts {
  list(): readonly number[];
}

/** `media_allowlist` (L03 §5.10): host plus optional path prefix. */
export interface MediaAllowlist {
  allows(url: URL): boolean;
}

export interface TargetContext {
  consumer: GuardedConsumer;
  policy: ConsumerPolicy;
  /** The calling session (the `web-fetch` loopback rule). */
  sessionId: string | undefined;
  /** The run's execution target is this machine (L00 §4.8). */
  local: boolean;
}

export interface CheckedTarget {
  host: string;
  port: number;
  /** The checked address the socket connects to. */
  address: string;
  /** Reached through the loopback exception (never proxied, never taints, L08 §5.5). */
  loopback: boolean;
}

export interface AddressDeps {
  resolver: HostResolver;
  sessionPorts: SessionPorts;
  kodaPorts: KodaPorts;
}

const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '::1']);

export function blocked(detail: string): KodaError {
  return new KodaError('net.ssrf_blocked', { detail });
}

export function portOf(url: URL): number {
  if (url.port !== '') return Number(url.port);
  return url.protocol === 'https:' ? 443 : 80;
}

/** The checks that need no DNS: scheme, userinfo, metadata names. */
export function checkShape(url: URL, policy: ConsumerPolicy): void {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new KodaError('net.blocked_scheme', { detail: 'scheme' });
  }
  if (policy.httpsOnly && url.protocol !== 'https:') {
    throw new KodaError('net.blocked_scheme', { detail: 'https only' });
  }
  if (url.username !== '' || url.password !== '') throw blocked('userinfo');
  if (METADATA_HOSTNAMES.has(normalise(url.hostname))) throw blocked('metadata host');
}

function normalise(host: string): string {
  return bareHost(host).toLowerCase().replace(/\.$/, '');
}

async function loopbackTarget(
  url: URL,
  host: string,
  port: number,
  ctx: TargetContext,
  deps: AddressDeps,
): Promise<CheckedTarget | undefined> {
  if (!LOOPBACK_NAMES.has(host)) return undefined;
  if (ctx.consumer !== 'web-fetch' || !ctx.local || ctx.sessionId === undefined) return undefined;
  if (deps.kodaPorts.list().includes(port)) return undefined;
  const held = await deps.sessionPorts.forSession(ctx.sessionId);
  if (!held.includes(port)) return undefined;
  return { host, port, address: host === '::1' ? '::1' : '127.0.0.1', loopback: true };
}

/** Resolves and checks one hop; throws `net.ssrf_blocked` when any rule refuses it. */
export async function checkTarget(
  url: URL,
  ctx: TargetContext,
  deps: AddressDeps,
): Promise<CheckedTarget> {
  checkShape(url, ctx.policy);
  const host = normalise(url.hostname);
  const port = portOf(url);
  const exception = await loopbackTarget(url, host, port, ctx, deps);
  if (exception) return exception;
  if (!ctx.policy.ports.includes(port)) throw blocked('port');
  let addresses: readonly string[];
  if (classifyAddress(host) !== undefined) addresses = [host];
  else {
    try {
      addresses = await deps.resolver(host);
    } catch {
      throw new KodaError('provider.unreachable', { detail: 'dns lookup failed' });
    }
  }
  if (addresses.length === 0) throw new KodaError('provider.unreachable', { detail: 'no address' });
  // Every answer must be global: a mixed answer is a rebinding attempt.
  for (const answer of addresses) {
    if (classifyAddress(bareHost(answer)) !== 'global') throw blocked('address');
  }
  const first = bareHost(addresses[0] ?? '');
  return { host, port, address: first, loopback: false };
}
