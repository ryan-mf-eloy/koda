import { useMemo } from 'react';
import type { ContextUsage } from '@/domain';
import { baselineContext, liveContext } from '../../lib/context-usage';
import { useChatStore } from '../../store/chat-store';
import { useChat } from '../chat-context';

/** The lead agent's context window in this conversation, kept in step with the live chat. */
export function useConversationContext(): ContextUsage | undefined {
  const { conversation, contextUsage, providers } = useChat();
  const id = conversation.id;
  const adjust = useChatStore((state) => state.chats[id]?.context);
  const count = useChatStore((state) => state.chats[id]?.messages.length ?? 0);
  const modelId = useChatStore((state) => state.chats[id]?.composer.modelId);
  const limit = providers.flatMap((p) => p.models).find((m) => m.id === modelId)?.contextWindow;

  // Conversations without a loaded snapshot start from the baseline instead of hiding the control.
  return useMemo(
    () =>
      adjust
        ? liveContext(contextUsage ?? baselineContext(limit), adjust, count, limit)
        : undefined,
    [contextUsage, adjust, count, limit],
  );
}
