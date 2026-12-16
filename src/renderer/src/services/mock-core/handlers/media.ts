import { normaliseHost } from '@koda/contracts/security/media-host';
import { fail, optionalKey, result, str } from '../kernel';
import type { MockHandlers } from './types';

/**
 * `media.allowOnce` / `media.addHost` (L03 §3), as the Core answers them. The web build has no
 * `koda-img` proxy, so a token loads nothing here; the shapes and errors match the Core's.
 */
let issued = 0;

function remote(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    fail('net.blocked_scheme', 'unparsable url');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') fail('net.blocked_scheme');
  if (url.username !== '' || url.password !== '') fail('net.blocked_scheme');
  return url;
}

function host(raw: string): string {
  return normaliseHost(raw) ?? fail('rpc.invalid_input', 'host');
}

export const mediaHandlers: MockHandlers = {
  'media.blockedRedirect': () => ({ host: null }),
  'media.allowOnce': (input, ctx) => {
    remote(str(input, 'url'));
    issued += 1;
    return result({ token: `mock-allow-once-${String(issued).padStart(8, '0')}` }, ctx.kernel.head);
  },
  'media.listHosts': (_, ctx) => ({
    items: [...ctx.state.mediaHosts.keys()]
      .sort()
      .map((key) => ({ ...ctx.state.mediaHosts.get(key) })),
  }),
  'media.addHost': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'media.addHost', () => {
      const name = host(str(input, 'host'));
      if (ctx.state.mediaHosts.get(name)?.source === 'user')
        return result({ ok: true }, ctx.kernel.head);
      ctx.state.mediaHosts.set(name, { host: name, source: 'user', pathPrefix: null });
      ctx.state.audit('media.host_added', null, null, { host: name });
      return result({ ok: true }, ctx.kernel.change('vault', 'media.allowlist', 'invalidate'));
    }),
  'media.removeHost': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'media.removeHost', () => {
      const name = host(str(input, 'host'));
      if (!ctx.state.mediaHosts.delete(name)) return result({ ok: true }, ctx.kernel.head);
      ctx.state.audit('media.host_removed', null, null, { host: name });
      return result({ ok: true }, ctx.kernel.change('vault', 'media.allowlist', 'invalidate'));
    }),
};
