import type { ClientRequest, IncomingMessage } from 'node:http';
import { KodaError, isKodaError, type CancelTimer, type Clock } from '../../kernel';
import { toResponse } from '../body';
import type { HostResolver } from '../egress';
import type { Transport } from '../transport';
import {
  checkShape,
  checkTarget,
  type CheckedTarget,
  type KodaPorts,
  type MediaAllowlist,
  type SessionPorts,
} from './address';
import { CONSUMERS, type ConsumerPolicy, type GuardedConsumer } from './consumers';

/**
 * `net.guardedFetch(consumer, url, opts)` (L03 §5.11, R109): every Core fetch of a URL that did not
 * come from the user's own configuration. One GET per hop on a socket opened to the checked
 * address (pinning), redirects followed only after the next hop passes the same checks (and the
 * media allow-list for `image-proxy` / `block-resolve`), no cookies, auth or referrer, the
 * consumer's timeouts and size cap. With `HTTPS_PROXY`, `transport.ts` tunnels to the checked IP
 * literal; a proxy that refuses it fails the fetch `net.ssrf_blocked`.
 */

export interface GuardedFetchOptions {
  /** Conditional request (L13): a match answers `304` with no body. */
  etag?: string | undefined;
  lastModified?: string | undefined;
  /** The calling session; needed for the `web-fetch` loopback exception. */
  sessionId?: string | undefined;
  /** The run executes on this machine (default false); the loopback exception needs it. */
  local?: boolean | undefined;
  /** A smaller cap than the consumer's (`web_fetch.max_bytes`). */
  maxBytes?: number | undefined;
  /**
   * `image-proxy` under a `media.allowOnce` token (L03 §5.10): the token covers its one URL and
   * that URL's redirects, so the media allow-list is not required on any hop. The address rules
   * (SSRF) still apply to every hop.
   */
  allowedOnce?: boolean | undefined;
  /** Only the image placeholder receives the redirect host, separately from trusted errors. */
  onBlockedMediaHost?: (host: string) => void;
  signal?: AbortSignal | undefined;
}

export interface GuardedResponse {
  /** The final URL after redirects. */
  url: string;
  status: number;
  headers: Headers;
  /** Media type without parameters, lower case; `null` when absent. */
  contentType: string | null;
  body: Uint8Array;
  notModified: boolean;
  /** Reached through the `web-fetch` loopback exception (does not taint, L08 §5.5). */
  loopback: boolean;
}

/** The `GuardedFetch` port (R109): what tools see instead of the provider funnel. */
export interface GuardedFetch {
  fetch(
    consumer: GuardedConsumer,
    url: string,
    options?: GuardedFetchOptions,
  ): Promise<GuardedResponse>;
}

export interface GuardedFetchDeps {
  clock: Clock;
  resolver: HostResolver;
  transport: Transport;
  sessionPorts: SessionPorts;
  kodaPorts: KodaPorts;
  mediaAllowlist: MediaAllowlist;
  /** `Accept-Language`; the user's language preference (L26). */
  acceptLanguage?: string | undefined;
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

function abortError(): Error {
  return new DOMException('The operation was aborted.', 'AbortError');
}

/** Maps provider-net's transport and body failures onto L03's `net.*` codes. */
function asNetError(error: unknown): unknown {
  if (!isKodaError(error)) return error;
  const detail = error.detail ?? '';
  if (error.code === 'provider.timeout') return new KodaError('net.timeout', { detail });
  if (error.code === 'provider.bad_response' && detail.includes('size cap')) {
    return new KodaError('net.too_large', { detail });
  }
  // L03 AC 16: a proxy that refuses the checked IP literal must not fall back to the name.
  if (error.code === 'provider.unreachable' && detail.startsWith('proxy refused')) {
    return new KodaError('net.ssrf_blocked', { detail });
  }
  // L03 §5.11: a host that cannot be reached (DNS, connect) is `net.unreachable` for every
  // consumer of the guard; `provider.unreachable` stays the model providers' own code.
  if (error.code === 'provider.unreachable') return new KodaError('net.unreachable', { detail });
  return error;
}

/**
 * A fixed class for a media type that is put in an error (adv-m3 tools #6): the remote
 * `Content-Type` is attacker-chosen text, so it never reaches an error detail or param — only
 * one of these words does.
 */
export function contentClass(type: string | null): string {
  if (type === null || type === '') return 'unknown';
  const top = /^([a-z]+)\/[a-z0-9.+-]+$/.exec(type)?.[1];
  switch (top) {
    case 'image':
    case 'audio':
    case 'video':
    case 'font':
    case 'text':
      return top;
    case 'application':
      if (type === 'application/pdf') return 'pdf';
      return /zip|tar|gzip|compress|7z|rar/.test(type) ? 'archive' : 'binary';
    default:
      return 'unknown';
  }
}

function mediaType(headers: Headers): string | null {
  const raw = headers.get('content-type');
  if (raw === null) return null;
  return raw.split(';')[0]?.trim().toLowerCase() || null;
}

export function createGuardedFetch(deps: GuardedFetchDeps): GuardedFetch {
  const { clock, transport } = deps;

  function headersFor(policy: ConsumerPolicy, options: GuardedFetchOptions) {
    const headers: Record<string, string> = {
      accept: policy.accept,
      'accept-language': deps.acceptLanguage ?? 'en',
      'accept-encoding': 'gzip, deflate, br',
      'user-agent': policy.userAgent,
    };
    if (options.etag !== undefined) headers['if-none-match'] = options.etag;
    if (options.lastModified !== undefined) headers['if-modified-since'] = options.lastModified;
    return headers;
  }

  /** One hop: connect timer until the socket is up, total deadline until headers. */
  async function hop(
    url: URL,
    target: CheckedTarget,
    headers: Record<string, string>,
    policy: ConsumerPolicy,
    deadline: number,
    signal: AbortSignal | undefined,
  ): Promise<IncomingMessage> {
    const cut = new AbortController();
    let req: ClientRequest | undefined;
    const timers: CancelTimer[] = [];
    let onAbort: (() => void) | undefined;
    try {
      return await new Promise<IncomingMessage>((resolve, reject) => {
        const fail = (error: Error) => {
          cut.abort();
          req?.destroy(error);
          reject(error);
        };
        if (signal?.aborted) return fail(abortError());
        onAbort = () => fail(abortError());
        signal?.addEventListener('abort', onAbort, { once: true });
        const left = Math.max(0, deadline - clock.now());
        const connect = clock.setTimer(Math.min(policy.connectMs, left), () =>
          fail(new KodaError('net.timeout', { detail: 'connect' })),
        );
        timers.push(connect);
        timers.push(
          clock.setTimer(left, () => fail(new KodaError('net.timeout', { detail: 'total' }))),
        );
        const onRequest = (r: ClientRequest) => {
          req = r;
          r.once('socket', (socket) => {
            if (!socket.connecting) connect();
            else socket.once('connect', () => connect());
          });
        };
        const raw = {
          url,
          method: 'GET',
          headers,
          body: undefined,
          // `discovery` keeps a loopback target off the proxy (transport.ts); everything else is
          // tunnelled to the checked literal when `HTTPS_PROXY` is set.
          pinned: {
            host: target.host,
            address: target.address,
            trust: target.loopback ? ('discovery' as const) : ('compiled' as const),
          },
        };
        transport.send(raw, onRequest, cut.signal).then(resolve, (error: unknown) => {
          fail(error instanceof Error ? error : new Error('transport failed'));
        });
      });
    } finally {
      for (const cancel of timers) cancel();
      if (onAbort) signal?.removeEventListener('abort', onAbort);
    }
  }

  async function guardedFetch(
    consumer: GuardedConsumer,
    rawUrl: string,
    options: GuardedFetchOptions = {},
  ): Promise<GuardedResponse> {
    const policy = CONSUMERS[consumer];
    const deadline = clock.now() + policy.totalMs;
    const maxBytes = Math.min(options.maxBytes ?? policy.maxBytes, policy.maxBytes);
    const headers = headersFor(policy, options);
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      throw new KodaError('net.blocked_scheme', { detail: 'unparsable url' });
    }
    const ctx = {
      consumer,
      policy,
      sessionId: options.sessionId,
      local: options.local ?? false,
      afterRemoteHop: false,
    };
    try {
      for (let hops = 0; ; hops += 1) {
        checkShape(url, policy);
        if (policy.mediaAllowlist && !options.allowedOnce && !deps.mediaAllowlist.allows(url)) {
          options.onBlockedMediaHost?.(url.hostname);
          throw new KodaError('net.ssrf_blocked', { detail: 'not on the media allow-list' });
        }
        const target = await checkTarget(url, ctx, deps);
        if (options.signal?.aborted) throw abortError();
        const res = await hop(url, target, headers, policy, deadline, options.signal);
        const status = res.statusCode ?? 0;
        const location = res.headers.location;
        if (REDIRECTS.has(status) && typeof location === 'string') {
          res.resume();
          if (hops >= policy.redirects) {
            throw new KodaError('net.ssrf_blocked', { detail: 'too many redirects' });
          }
          try {
            url = new URL(location, url);
          } catch {
            throw new KodaError('net.blocked_scheme', { detail: 'bad redirect location' });
          }
          // Once a hop was not a loopback target, no later hop may use the loopback exception.
          if (!target.loopback) ctx.afterRemoteHop = true;
          continue;
        }
        const response = toResponse(
          res,
          {
            maxBytes,
            idleMs: Math.max(0, deadline - clock.now()),
            deadline,
            signal: options.signal,
          },
          clock,
          () => undefined,
        );
        const type = mediaType(response.headers);
        // Every 2xx with a body is checked, not only 200 (adv-m3 tools #20).
        if (policy.contentTypes !== null && status >= 200 && status < 300 && status !== 204) {
          if (type === null || !policy.contentTypes.includes(type)) {
            await response.body?.cancel();
            throw new KodaError('tool.unsupported_content', { detail: contentClass(type) });
          }
        }
        const body = new Uint8Array(await response.arrayBuffer());
        return {
          url: url.href,
          status,
          headers: response.headers,
          contentType: type,
          body,
          notModified: status === 304,
          loopback: target.loopback,
        };
      }
    } catch (error) {
      throw asNetError(error);
    }
  }

  return { fetch: guardedFetch };
}
