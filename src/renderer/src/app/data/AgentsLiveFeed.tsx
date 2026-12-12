import { useCallback } from 'react';
import { toAgentLiveView, useStream, type AgentLiveItem, type StreamFrame } from '@/services';
import { isBusyMood, useAgentLiveStore, type AgentLive } from '@/shared/agents';
import { translateMessage } from './translate-message';

/** Entries this feed wrote, to tell them from the chat store's own (until R-b moves the chat). */
const written = new WeakSet<AgentLive>();

/** The Core validated the item (L30 §5.12); this only keeps a malformed frame out of the store. */
function isAgentLiveItem(item: unknown): item is AgentLiveItem {
  if (typeof item !== 'object' || item === null) return false;
  const row = item as Partial<Record<keyof AgentLiveItem, unknown>>;
  return typeof row.agentId === 'string' && typeof row.mood === 'string';
}

/**
 * Applies `agents.live` items to the live store (L30 §5.7, §5.9 row 28). While the chat store
 * still plays its own replies, an agent it is driving (a busy entry the feed did not write) is
 * left alone, as the old renderer simulator did.
 */
export function applyAgentLiveItems(items: readonly unknown[]): void {
  for (const item of items) {
    if (!isAgentLiveItem(item)) continue;
    const store = useAgentLiveStore.getState();
    const view = toAgentLiveView(item, translateMessage);
    const current = store.live[view.agentId];
    if (current && !written.has(current) && isBusyMood(current.mood)) continue;
    const next: AgentLive = { mood: view.mood, activity: view.activity };
    written.add(next);
    store.setLive(view.agentId, next);
  }
}

/**
 * Mounted once in the app: follows `agents.live`, so every avatar and status line moves with the
 * Core's live facts (on the web, the mock Core's simulator). Replaces the renderer simulator.
 */
export function AgentsLiveFeed() {
  const onFrame = useCallback((frame: StreamFrame) => {
    if (frame.type === 'items') applyAgentLiveItems(frame.items);
  }, []);
  useStream('agents.live', {}, onFrame);
  return null;
}
