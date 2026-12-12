import { create } from 'zustand';
import { allowRemoteImageOnce, errorCode, runCommand } from '@/services';

/**
 * Remote images (L03 §5.10): the renderer never loads a remote URL itself. After a click the Core
 * fetches it: **Load once** asks `media.allowOnce` for a token for that one URL, **Always load from
 * this host** asks `media.addHost` (a host-wide row of `media_allowlist`). Both answer through
 * `koda-img://proxy/<base64url(url)>[?t=<token>]`, which main serves from the Core.
 */

export const IMAGE_SCHEME = 'koda-img';

/** Base64url of the UTF-8 bytes of `text`, without padding (the form `koda-img` parses). */
export function base64url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The `koda-img` address of a remote URL, with the token of a "Load once" when there is one. */
export function proxyUrl(url: string, token?: string): string {
  const base = `${IMAGE_SCHEME}://proxy/${base64url(url)}`;
  return token ? `${base}?t=${encodeURIComponent(token)}` : base;
}

/** `{ url, host }` of an absolute http(s) URL, or null for anything else (never loaded). */
export function remoteOf(raw: string | undefined): { url: string; host: string } | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username !== '' || parsed.password !== '') return null;
    return { url: raw, host: parsed.hostname.toLowerCase() };
  } catch {
    return null;
  }
}

interface RemoteImageState {
  /** A "Load once" token per URL, valid 10 minutes in the Core (it serves the URL from its cache). */
  tokens: Record<string, string>;
  /** Hosts the person allowed in this window; the Core keeps them for good. */
  hosts: Record<string, true>;
  /** URLs whose host the person allowed with that very click: they load without a token. */
  direct: Record<string, true>;
  /** URLs the Core would not serve (403, 502): the placeholder shows again. */
  failed: Record<string, true>;
  markFailed: (url: string) => void;
}

export const useRemoteImages = create<RemoteImageState>()((set) => ({
  tokens: {},
  hosts: {},
  direct: {},
  failed: {},
  markFailed: (url) => set((state) => ({ failed: { ...state.failed, [url]: true } })),
}));

/** Asks the Core for a one-URL token. True once the image may load. */
export async function loadOnce(url: string): Promise<boolean> {
  try {
    const token = await allowRemoteImageOnce(url);
    useRemoteImages.setState((state) => {
      const failed = { ...state.failed };
      delete failed[url];
      return { tokens: { ...state.tokens, [url]: token }, failed };
    });
    return true;
  } catch (error) {
    // The data layer showed the reason; anything else is a bug that must surface.
    if (errorCode(error) !== undefined) return false;
    throw error;
  }
}

/** Adds the host to the Core's allow-list (the person confirmed it is host-wide). */
export async function alwaysLoadHost(host: string, url: string): Promise<boolean> {
  try {
    await runCommand('media.addHost', { host });
    useRemoteImages.setState((state) => {
      const failed = { ...state.failed };
      delete failed[url];
      return {
        hosts: { ...state.hosts, [host]: true },
        direct: { ...state.direct, [url]: true },
        failed,
      };
    });
    return true;
  } catch (error) {
    if (errorCode(error) !== undefined) return false;
    throw error;
  }
}

/** Test hook. */
export function resetRemoteImages(): void {
  useRemoteImages.setState({ tokens: {}, hosts: {}, direct: {}, failed: {} });
}
