import type { SessionStreamItem } from '@/services';

type Frame = (callback: () => void) => unknown;
type Cancel = (handle: unknown) => void;

/** One animation frame; a timer where there is none (tests, a hidden page). */
const frame: Frame =
  typeof requestAnimationFrame === 'function'
    ? (callback) => requestAnimationFrame(callback)
    : (callback) => setTimeout(callback, 16);
const cancelFrame: Cancel =
  typeof cancelAnimationFrame === 'function'
    ? (handle) => cancelAnimationFrame(handle as number)
    : (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>);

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
 */
export function createChatBatcher(
  apply: (conversationId: string, items: SessionStreamItem[]) => void,
): ChatBatcher {
  const queued = new Map<string, SessionStreamItem[]>();
  let handle: unknown;

  const run = (conversationId?: string) => {
    const ids = conversationId === undefined ? [...queued.keys()] : [conversationId];
    for (const id of ids) {
      const items = queued.get(id);
      queued.delete(id);
      if (items?.length) apply(id, items);
    }
    if (queued.size === 0 && handle !== undefined) {
      cancelFrame(handle);
      handle = undefined;
    }
  };

  return {
    feed: (conversationId, items) => {
      if (items.length === 0) return;
      queued.set(conversationId, [...(queued.get(conversationId) ?? []), ...items]);
      handle ??= frame(() => {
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
