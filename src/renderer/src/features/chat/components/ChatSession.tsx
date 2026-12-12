import { useCallback, useEffect, useMemo } from 'react';
import { coreEntityId, useStream, type SessionStreamItem, type StreamFrame } from '@/services';
import { loadTranscript } from '../store/chat-load';
import { feedChat, flushChat, useChatStore } from '../store/chat-store';

/**
 * Follows `sessions.events` of the open conversation (L06 §3.3, L30 §5.7) and folds the items
 * into the chat store, one batch per animation frame. It resumes from the read point of the page
 * the transcript was loaded from, so nothing is missed or shown twice; a `resync` (the Core lost
 * the cursor) loads the transcript again. Renders nothing.
 */
export function ChatSession({ conversationId }: { conversationId: string }) {
  const asOf = useChatStore((state) => state.chats[conversationId]?.asOf);
  const input = useMemo(
    () => ({
      conversationId: coreEntityId('cnv', conversationId) as `cnv_${string}`,
      ...(asOf ? { after: asOf } : {}),
    }),
    [conversationId, asOf],
  );

  const onFrame = useCallback(
    (frame: StreamFrame) => {
      if (frame.type === 'items') {
        feedChat(conversationId, frame.items as SessionStreamItem[]);
        return;
      }
      if (frame.type !== 'resync') return;
      // The stream restarts from the Core's head: what was missed is read again.
      const composer = useChatStore.getState().chats[conversationId]?.composer;
      if (composer) void loadTranscript(conversationId, composer).catch(() => {});
    },
    [conversationId],
  );

  useStream('sessions.events', input, onFrame);
  // What is queued for the next frame is applied before the screen goes away.
  useEffect(() => () => flushChat(conversationId), [conversationId]);
  return null;
}
