import { isKodaError } from '../../kernel';
import type { GuardedFetch, MediaAllowlist } from '../../provider-net';
import type { BlockMedia } from './block-media';
import type { ToolCtx } from './spec';

/**
 * Link previews of agent blocks (L03 §5.10, L08 §5.11): resolved at tool time only for a host on
 * `media_allowlist` in an untainted session, through the guard (`block-resolve`); otherwise the
 * Core stores the URL alone and the renderer offers "Show preview". Page text is data shown as
 * text (never HTML), cut to the block's limits.
 */

export interface Preview {
  url: string;
  site: string;
  title: string;
  description?: string;
  image?: string;
}

const SHORT = 500;
const LABEL = 200;

function decodeEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function meta(html: string, name: string): string | undefined {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const key = /\b(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (key?.toLowerCase() !== name) continue;
    const content = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (content !== undefined) return decodeEntities(content).trim();
  }
  return undefined;
}

function titleOf(html: string): string | undefined {
  const raw = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1];
  return raw === undefined ? undefined : decodeEntities(raw).trim();
}

export function bareUrlPreview(url: string): Preview {
  return { url, site: new URL(url).hostname.slice(0, LABEL), title: url.slice(0, SHORT) };
}

export function createLinkPreviews(deps: {
  guarded: GuardedFetch;
  allowlist: MediaAllowlist;
  media: BlockMedia;
}) {
  async function preview(url: string, ctx: ToolCtx): Promise<Preview> {
    const bare = bareUrlPreview(url);
    if (ctx.taint === 'tainted' || !deps.allowlist.allows(new URL(url))) return bare;
    let html: string;
    try {
      const response = await deps.guarded.fetch('block-resolve', url, { signal: ctx.signal });
      if (response.status !== 200 || response.contentType !== 'text/html') return bare;
      html = new TextDecoder().decode(response.body);
    } catch (error) {
      if (isKodaError(error)) return bare;
      throw error;
    }
    const title = meta(html, 'og:title') ?? titleOf(html);
    const description = meta(html, 'og:description') ?? meta(html, 'description');
    const site = meta(html, 'og:site_name');
    const out: Preview = {
      url,
      site: (site ?? bare.site).slice(0, LABEL),
      title: (title ?? bare.title).slice(0, SHORT),
    };
    if (description) out.description = description.slice(0, SHORT);
    const image = meta(html, 'og:image');
    if (image?.startsWith('https://')) {
      const stored = await deps.media.remoteImage(image, ctx);
      if (stored) out.image = `koda-blob://${stored.blobId}`;
    }
    return out;
  }
  return { preview };
}

export type LinkPreviews = ReturnType<typeof createLinkPreviews>;
