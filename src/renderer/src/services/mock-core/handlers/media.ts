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
  const trimmed = raw.trim().replace(/\.$/, '').toLowerCase();
  if (trimmed === '' || /[/:@?#\s]/.test(trimmed)) fail('rpc.invalid_input', 'host');
  let ascii: string;
  try {
    ascii = new URL(`https://${trimmed}/`).hostname;
  } catch {
    fail('rpc.invalid_input', 'host');
  }
  if (!/^[a-z0-9.-]+$/.test(ascii) || ascii.split('.').some((l) => l === '')) {
    fail('rpc.invalid_input', 'host');
  }
  return ascii;
}

export const mediaHandlers: MockHandlers = {
  'media.allowOnce': (input, ctx) => {
    remote(str(input, 'url'));
    issued += 1;
    return result({ token: `mock-allow-once-${String(issued).padStart(8, '0')}` }, ctx.kernel.head);
  },
  'media.addHost': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'media.addHost', () => {
      const name = host(str(input, 'host'));
      return result(
        { ok: true as const },
        ctx.kernel.change('settings', `media.allowlist:${name}`),
      );
    }),
};
