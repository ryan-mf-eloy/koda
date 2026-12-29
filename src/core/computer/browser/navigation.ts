import type { Page } from 'playwright-core';
import { KodaError } from '../../kernel';
import { allowedDocument } from './document-guard';
import { browserCrashed, documentBlocked, navigationError, pageFailed } from './errors';
import type { NavigationResult } from './ports';
import type { PageState } from './page-state';

/** What an action of a page needs to know about its browser. */
export interface Watched {
  state: PageState;
  /** The browser ended without a close of the Core. */
  onLost(listener: () => void): () => void;
  /** Whether the Core closed the page or the browser. */
  ended(): boolean;
}

/** Runs an action, ends it at once when the browser ends, and names a refused document. */
export async function watch<T>(at: Watched, action: (page: Page) => Promise<T>): Promise<T> {
  const { state } = at;
  if (state.crashed()) throw browserCrashed();
  state.begin();
  const before = state.attempts();
  const stop: (() => void)[] = [];
  const crash = new Promise<never>((_resolve, reject) => {
    const fail = () => reject(browserCrashed());
    stop.push(state.onCrash(fail), at.onLost(fail));
  });
  const refused = () => (state.attempts() > before ? state.blocked() : null);
  try {
    const value = await Promise.race([action(state.page), crash]);
    const blocked = refused();
    if (blocked) throw documentBlocked(blocked.host);
    return value;
  } catch (error) {
    if (error instanceof KodaError) throw error;
    if (state.crashed()) throw browserCrashed();
    const blocked = refused();
    if (blocked) throw documentBlocked(blocked.host);
    if (at.ended()) throw new KodaError('computer.ended');
    throw error;
  } finally {
    for (const off of stop) off();
  }
}

export async function navigate(
  at: Watched,
  url: string,
  options: { timeoutMs: number; signal: AbortSignal },
): Promise<NavigationResult> {
  if (!allowedDocument(url) || url.startsWith('blob:')) throw documentBlocked('');
  const { signal } = options;
  if (signal.aborted) throw pageFailed('aborted');
  let onAbort: () => void = () => undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      const stopped = at.state.cdp().then((session) => session.send('Page.stopLoading'));
      stopped.catch(() => undefined);
      reject(pageFailed('aborted'));
    };
  });
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    return await watch(at, async (page) => {
      await at.state.settled();
      const going = page.goto(url, { waitUntil: 'domcontentloaded', timeout: options.timeoutMs });
      const response = await Promise.race([going, aborted]);
      return { url: page.url(), title: await page.title(), httpStatus: response?.status() ?? null };
    });
  } catch (error) {
    throw navigationError(error);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}
