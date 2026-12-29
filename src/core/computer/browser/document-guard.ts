import type { BrowserContext, Frame, Page, Request } from 'playwright-core';

/**
 * Which documents a browser may show (L23 §5.1): `http`, `https`, `about:blank` and what a page
 * makes itself (`about:srcdoc`, `blob:`). Addresses are the matter of the proxy.
 */
export function allowedDocument(url: string): boolean {
  return /^(?:https?:|blob:https?:)/i.test(url) || /^about:(?:blank|srcdoc)(?:[?#]|$)/i.test(url);
}

/** `host:port` as the listener names it. Null for a document without one. */
export function endpointOf(url: string): string | null {
  const parsed = URL.parse(url);
  if (!parsed || !/^https?:$/.test(parsed.protocol)) return null;
  const host = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  return `${host.toLowerCase()}:${parsed.port || (parsed.protocol === 'https:' ? 443 : 80)}`;
}

export const hostOf = (endpoint: string) => endpoint.slice(0, endpoint.lastIndexOf(':'));

/** The first request of a chain of redirects. */
export function firstOf(request: Request): Request {
  let first = request;
  for (let from = first.redirectedFrom(); from; from = first.redirectedFrom()) first = from;
  return first;
}

/**
 * Refuses a scheme before the request. Some, like `data:`, never pass here: see `watchFrames`. Only
 * a refused main document counts as one for the caller: a frame of an advertisement does not make
 * the page around it fail.
 */
export async function routeSchemes(context: BrowserContext, refused: (page: Page | null) => void) {
  await context.route('**/*', async (route, request) => {
    if (!request.isNavigationRequest() || allowedDocument(request.url())) return route.fallback();
    const page = pageOf(request);
    if (!page || request.frame() === page.mainFrame()) refused(page);
    return route.abort('blockedbyclient');
  });
}

function pageOf(request: Request): Page | null {
  try {
    return request.frame().page();
  } catch {
    // The first request of a popup comes before its page.
    return null;
  }
}

/** A document that got in another way is replaced at once. An error page of Chromium may stay. */
export function watchFrames(page: Page, refused: () => void) {
  const check = (frame: Frame) => {
    const url = frame.url();
    if (url === '' || allowedDocument(url) || url.startsWith('chrome-error:')) return;
    if (frame === page.mainFrame()) refused();
    frame.goto('about:blank').catch(() => page.close().catch(() => undefined));
  };
  page.on('framenavigated', check);
  for (const frame of page.frames()) check(frame);
}
