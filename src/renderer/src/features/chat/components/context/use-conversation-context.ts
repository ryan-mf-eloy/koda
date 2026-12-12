import { useMemo } from 'react';
import type { ContextUsage } from '@/domain';
import { ON_MOCK_CORE } from '@/services';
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

  // The meter is the Core's from M4 (L07, `context.usage`). Until then a real Core has no snapshot:
  // the control is not shown, rather than a baseline made up from the message count. The web demo
  // keeps its baseline for conversations without a fixture snapshot.
  return useMemo(() => {
    if (!adjust) return undefined;
    if (!contextUsage && !ON_MOCK_CORE) return undefined;
    return liveContext(contextUsage ?? baselineContext(limit), adjust, count, limit);
  }, [contextUsage, adjust, count, limit]);
}
