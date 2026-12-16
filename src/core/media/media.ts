import { domainToASCII } from 'node:url';
import { withinMediaPrefix } from '../provider-net';
import type { WriteTx } from '../db';
import { KodaError, isKodaError } from '../kernel';
import { createImageCache } from './image-cache';
import type { FetchedImage, MediaDeps } from './ports';
import { createAllowOnceTokens, remoteUrl } from './tokens';

/**
 * Remote images (L03 §3, §5.10, §5.11): `media.allowOnce`, `media.addHost` and the Core side of
 * `koda-img` (`fetchImage`, asked by main). A URL is fetched only through `net.guardedFetch`
 * consumer `image-proxy` (SSRF rules, 10 MiB, image types only), and only when it matches
 * `media_allowlist` (every hop) or carries a valid `allowOnce` token (which covers its redirects).
 * For a URL matched by a `default` row the query string is dropped before the fetch. Tainted runs
 * (L09): the Core stores their remote images as placeholders even for allow-listed hosts (U's
 * `render_block`), so only a click — a token — loads them.
 */

/** Lowercase ASCII (punycode) host, or null when it is not a host name. */
export function normaliseHost(raw: string): string | null {
  const trimmed = raw.trim().replace(/\.$/, '');
  if (trimmed === '' || /[/:@?#\s]/.test(trimmed)) return null;
  const ascii = domainToASCII(trimmed.toLowerCase());
  if (ascii === '' || !/^[a-z0-9.-]+$/.test(ascii) || ascii.split('.').some((l) => l === '')) {
    return null;
  }
  return ascii;
}

export function createMedia(deps: MediaDeps) {
  const tokens = createAllowOnceTokens(deps);
  const cache = createImageCache({ dir: deps.cacheDir, clock: deps.clock });
  const rowOf = deps.db.conn.prepare(
    'select source, path_prefix from media_allowlist where host = ?',
  );

  /** The allow-list row matching `url` (an `https` URL only, L03 §5.10). */
  function matched(url: URL): { source: string } | null {
    if (url.protocol !== 'https:') return null;
    const row = rowOf.get(url.hostname.toLowerCase()) as
      { source: string; path_prefix: string | null } | undefined;
    if (!row) return null;
    return row.path_prefix === null || withinMediaPrefix(url.pathname, row.path_prefix)
      ? row
      : null;
  }

  async function fetchImage(input: {
    url: string;
    token?: string | undefined;
  }): Promise<FetchedImage> {
    let url: URL;
    try {
      url = remoteUrl(input.url);
    } catch {
      return { status: 'failed', code: 'net.blocked_scheme' };
    }
    const grant = tokens.check(input.token, input.url);
    const row = matched(url);
    if (!row && grant === null) return { status: 'blocked', host: url.hostname };
    const target = new URL(url);
    if (row?.source === 'default' && grant === null) target.search = '';
    const cached = cache.get(target.href);
    if (cached) return { status: 'ok', ...cached };
    if (!row && grant === 'cached') return { status: 'blocked', host: url.hostname };
    if (grant === 'fresh' && input.token !== undefined) tokens.use(input.token);
    let blockedHost: string | undefined;
    try {
      const response = await deps.guarded.fetch('image-proxy', target.href, {
        allowedOnce: grant === 'fresh',
        onBlockedMediaHost: (host) => {
          blockedHost = host;
        },
      });
      if (response.status !== 200 || response.contentType === null) {
        return { status: 'failed', code: 'provider.bad_response' };
      }
      cache.put(target.href, response.contentType, response.body);
      return { status: 'ok', contentType: response.contentType, data: response.body };
    } catch (error) {
      if (isKodaError(error)) {
        if (error.code === 'net.ssrf_blocked' && blockedHost) {
          return { status: 'blocked', host: blockedHost };
        }
        return { status: 'failed', code: error.code };
      }
      deps.logger.warn('image fetch failed', { error });
      return { status: 'failed', code: 'core.internal' };
    }
  }

  return {
    /** `media.allowOnce` (local-only): a token for that one URL, valid 10 min. */
    allowOnce(input: { url: string }): { token: string } {
      remoteUrl(input.url);
      return { token: tokens.issue(input.url) };
    },
    /** `media.addHost` (local-only): a host-wide `user` row (a `default` row becomes one). */
    addHost(input: { host: string }, feed: (tx: WriteTx) => number) {
      const host = normaliseHost(input.host);
      if (!host) throw new KodaError('rpc.invalid_input', { detail: 'host' });
      const changeSeq = deps.db.write((tx) => {
        tx.conn
          .prepare(
            `insert into media_allowlist (host, source, path_prefix, added_at) values (?, 'user', null, ?)
             on conflict (host) do update set source = 'user', path_prefix = null`,
          )
          .run(host, deps.clock.now());
        return feed(tx);
      });
      return { value: { ok: true as const }, changeSeq };
    },
    fetchImage,
  };
}

export type Media = ReturnType<typeof createMedia>;
