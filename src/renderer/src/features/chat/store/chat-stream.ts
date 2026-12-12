import type { SessionStreamItem } from '@/services';

/** While the page is hidden an animation frame never fires: a timer applies what arrives. */
export const HIDDEN_FLUSH_MS = 250;

const isHidden = () => typeof document !== 'undefined' && document.hidden;

type Handle = { raf: number } | { timer: ReturnType<typeof setTimeout> };

/** One animation frame; a timer where there is none (tests) or the page is hidden. */
function schedule(callback: () => void): Handle {
  if (!isHidden() && typeof requestAnimationFrame === 'function')
    return { raf: requestAnimationFrame(callback) };
  return { timer: setTimeout(callback, isHidden() ? HIDDEN_FLUSH_MS : 16) };
}

function cancel(handle: Handle): void {
  if ('raf' in handle) cancelAnimationFrame(handle.raf);
  else clearTimeout(handle.timer);
}

export interface ChatBatcher {
  /** Queues stream items of a conversation; they are applied together at the next frame. */
  feed: (conversationId: string, items: readonly SessionStreamItem[]) => void;
  /** Applies what is queued now (a conversation, or all of them). */
  flush: (conversationId?: string) => void;
  /** Forgets what is queued for a conversation (it is being reloaded). */
  drop: (conversationId: string) => void;
}

/**
 * Streaming text arrives faster than the screen paints: items are collected and applied once per
 * animation frame (L27 B6, B7), in arrival order, so a burst of deltas is one store update and
 * one render. Events and deltas share the queue, so the transcript never sees them out of order.
 * A hidden page paints no frames, so it flushes on a timer instead and on `visibilitychange`, and
 * the transcript, phase and pending card never go stale behind a minimised window.
 */
export function createChatBatcher(
  apply: (conversationId: string, items: SessionStreamItem[]) => void,
): ChatBatcher {
  const queued = new Map<string, SessionStreamItem[]>();
  let handle: Handle | undefined;

  const run = (conversationId?: string) => {
    const ids = conversationId === undefined ? [...queued.keys()] : [conversationId];
    for (const id of ids) {
      const items = queued.get(id);
      queued.delete(id);
      if (items?.length) apply(id, items);
    }
    if (queued.size === 0 && handle !== undefined) {
      cancel(handle);
      handle = undefined;
    }
  };

  // The page hides or shows: what waits for a frame that will not come is applied now.
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => run());

  return {
    feed: (conversationId, items) => {
      if (items.length === 0) return;
      // Appended into the queue it has: a long run in a hidden window is not copied per feed.
      const waiting = queued.get(conversationId);
      if (waiting) for (const one of items) waiting.push(one);
      else queued.set(conversationId, [...items]);
      handle ??= schedule(() => {
        handle = undefined;
        run();
      });
    },
    flush: run,
    drop: (conversationId) => {
      queued.delete(conversationId);
    },
  };
}
