import { create } from 'zustand';
import type { AutoCompactSetting, ComposerSettings } from '@/domain';
import {
  applySessionItem,
  legacyEntityId,
  type MessageEntity,
  type SessionStreamItem,
} from '@/services';
import { translateMessage } from '@/shared/i18n/translate-message';
import { deriveChat } from './chat-derive';
import { createChatBatcher } from './chat-stream';
import type { Attachment, ChatSeed, ConversationChat } from './chat-types';
import { forgetRunAgents, runAgents, trackRunAgents } from './run-agents';

export type {
  Attachment,
  ChatLoad,
  ChatPhase,
  ChatRun,
  ConversationChat,
  Delivery,
  OutgoingMessage,
  QueuedMessage,
} from './chat-types';

/**
 * The chat screens' state (L30 §5.9 row 13, L06 §9). The messages, the phase, the queue and the
 * head run are the Core's: the transcript is read with `messages.list` and followed with
 * `sessions.events`, and `chat-commands.ts` sends every change as a command. Only what belongs to
 * the screen stays here: the draft, the message being replied to, the composer's choices and
 * the context meter's local adjustments (the meter is the Core's from M4, L07).
 */
interface ChatState {
  chats: Record<string, ConversationChat>;
  /** Starts (or restarts, after a reload) a conversation from a page of `messages.list`. */
  seed: (conversationId: string, seed: ChatSeed) => void;
  setLoad: (conversationId: string, load: ConversationChat['load']) => void;
  /** Folds stream items into the transcript (the batcher calls it once per frame). */
  applyItems: (conversationId: string, items: readonly SessionStreamItem[]) => void;
  /** Older messages, from `messages.list` `before`: they go in front. */
  prependOlder: (conversationId: string, items: MessageEntity[], nextCursor: number | null) => void;
  setLoadingOlder: (conversationId: string, loading: boolean) => void;
  /** Re-derives the views (a run's agent became known). */
  redrive: (conversationId: string) => void;
  rememberAttachments: (conversationId: string, messageId: string, files: Attachment[]) => void;
  setDraft: (conversationId: string, draft: string) => void;
  setReplyTo: (conversationId: string, messageId: string | undefined) => void;
  setComposer: (conversationId: string, patch: Partial<ComposerSettings>) => void;
  setAutoCompact: (conversationId: string, value: AutoCompactSetting) => void;
  /** Summarises the thread: message tokens drop to `messageTokens` (web build only until M4). */
  compactContext: (conversationId: string, messageTokens: number) => void;
  /** `/clear`: the context meter starts again from the messages that follow. */
  restartContext: (conversationId: string) => void;
}

function sameSession(previous: ConversationChat | undefined, seed: ChatSeed) {
  return previous?.asOf?.sessionId === seed.transcript.cursor?.sessionId ? previous : undefined;
}

const derive = (chat: ConversationChat, transcript = chat.transcript) =>
  deriveChat(transcript, runAgents, chat.attachments, translateMessage);

export const useChatStore = create<ChatState>()((set, get) => {
  const patchChat = (id: string, patch: (chat: ConversationChat) => Partial<ConversationChat>) =>
    set((state) => {
      const chat = state.chats[id];
      if (!chat) return state;
      return { chats: { ...state.chats, [id]: { ...chat, ...patch(chat) } } };
    });

  return {
    chats: {},

    seed: (id, seed) =>
      set((state) => {
        const previous = state.chats[id];
        const current = sameSession(previous, seed);
        const attachments = previous?.attachments ?? {};
        const derived = deriveChat(seed.transcript, runAgents, attachments, translateMessage);
        const chat: ConversationChat = {
          ...derived,
          attachments,
          transcript: seed.transcript,
          load: 'ready',
          coreId: seed.coreId,
          asOf: seed.transcript.cursor,
          nextCursor: seed.nextCursor,
          loadingOlder: false,
          draft: previous?.draft ?? '',
          replyToId: current?.replyToId,
          composer: seed.composer,
          context: {
            ...(seed.autoCompact !== undefined ? { autoCompactAt: seed.autoCompact } : {}),
            ...current?.context,
            baseCount: derived.messages.length,
          },
          joined: previous?.joined ?? [],
          queuePaused: seed.queuePaused || derived.queuePaused,
        };
        return { chats: { ...state.chats, [id]: chat } };
      }),

    setLoad: (id, load) => patchChat(id, () => ({ load })),

    applyItems: (id, items) => {
      const chat = get().chats[id];
      if (!chat) return;
      let transcript = chat.transcript;
      let joined = chat.joined;
      for (const item of items) {
        transcript = applySessionItem(transcript, item);
        if (item.kind === 'event' && item.type === 'member.joined') {
          const agent = legacyEntityId(String(item.payload.agentId));
          if (!joined.includes(agent)) joined = [...joined, agent];
        }
      }
      patchChat(id, (current) => ({ transcript, joined, ...derive(current, transcript) }));
      trackRunAgents(transcript.runs, () => get().redrive(id));
    },

    prependOlder: (id, items, nextCursor) =>
      patchChat(id, (chat) => {
        const known = new Set(chat.transcript.messages.map((message) => message.id));
        const transcript = {
          ...chat.transcript,
          messages: [...items.filter((row) => !known.has(row.id)), ...chat.transcript.messages],
        };
        const derived = derive(chat, transcript);
        return {
          transcript,
          ...derived,
          nextCursor,
          loadingOlder: false,
          // Older messages are part of the snapshot the meter started from.
          context: { ...chat.context, baseCount: chat.context.baseCount + items.length },
        };
      }),

    setLoadingOlder: (id, loadingOlder) => patchChat(id, () => ({ loadingOlder })),

    redrive: (id) => patchChat(id, (chat) => derive(chat)),

    rememberAttachments: (id, messageId, files) =>
      patchChat(id, (chat) => {
        const attachments = { ...chat.attachments, [messageId]: files };
        return {
          attachments,
          ...deriveChat(chat.transcript, runAgents, attachments, translateMessage),
        };
      }),

    setDraft: (id, draft) => patchChat(id, () => ({ draft })),
    setReplyTo: (id, replyToId) => patchChat(id, () => ({ replyToId })),
    setComposer: (id, patch) =>
      patchChat(id, (chat) => ({ composer: { ...chat.composer, ...patch } })),
    setAutoCompact: (id, autoCompactAt) =>
      patchChat(id, (chat) => ({ context: { ...chat.context, autoCompactAt } })),
    compactContext: (id, messageTokens) =>
      patchChat(id, (chat) => ({
        context: { ...chat.context, messageTokens, baseCount: chat.messages.length },
      })),
    restartContext: (id) =>
      patchChat(id, (chat) => ({
        replyToId: undefined,
        context: { ...chat.context, messageTokens: 0, baseCount: chat.messages.length },
      })),
  };
});

const batcher = createChatBatcher((id, items) => useChatStore.getState().applyItems(id, items));

/** Queues `sessions.events` items for the next animation frame (L27 B6, B7). */
export const feedChat = batcher.feed;
/** Applies the queued items now (tests, and before a command reads the transcript). */
export const flushChat = batcher.flush;
/** Forgets the queued items of a conversation about to be reloaded. */
export const dropQueuedChat = batcher.drop;

/** Test helper: forget every conversation. */
export function resetChatStore(): void {
  for (const id of Object.keys(useChatStore.getState().chats)) batcher.drop(id);
  forgetRunAgents();
  useChatStore.setState({ chats: {} });
}
