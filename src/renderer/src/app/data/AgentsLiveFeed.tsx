import { useCallback } from 'react';
import { toAgentLiveView, useStream, type AgentLiveItem, type StreamFrame } from '@/services';
import { useAgentLiveStore } from '@/shared/agents';
import { translateMessage } from '@/shared/i18n/translate-message';

/** The Core validated the item (L30 §5.12); this only keeps a malformed frame out of the store. */
function isAgentLiveItem(item: unknown): item is AgentLiveItem {
  if (typeof item !== 'object' || item === null) return false;
  const row = item as Partial<Record<keyof AgentLiveItem, unknown>>;
  return typeof row.agentId === 'string' && typeof row.mood === 'string';
}

/**
 * Applies `agents.live` items to the live store (L30 §5.7, §5.9 row 28): the only writer of an
 * agent's live mood, activity line, working count and context share. The chat store never writes to it (L06 §9).
 */
export function applyAgentLiveItems(items: readonly unknown[]): void {
  for (const item of items) {
    if (!isAgentLiveItem(item)) continue;
    const store = useAgentLiveStore.getState();
    const view = toAgentLiveView(item, translateMessage);
    store.setLive(view.agentId, {
      mood: view.mood,
      activity: view.activity,
      workingCount: view.workingCount,
      contextUsage: view.contextUsage,
    });
  }
}

/**
 * Mounted once in the app: follows `agents.live`, so every avatar and status line moves with the
 * Core's live facts (on the web, the mock Core's simulator).
 */
export function AgentsLiveFeed() {
  const onFrame = useCallback((frame: StreamFrame) => {
    if (frame.type === 'items') applyAgentLiveItems(frame.items);
  }, []);
  useStream('agents.live', {}, onFrame);
  return null;
}
