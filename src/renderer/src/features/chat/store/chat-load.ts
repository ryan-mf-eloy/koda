import type { ComposerSettings } from '@/domain';
import {
  coreEntityId,
  emptyTranscript,
  legacyModelId,
  readQuery,
  type RunView,
  type Transcript,
} from '@/services';
import { dropQueuedChat, useChatStore } from './chat-store';

/** L06 §3.1: the first page and each older one. */
export const PAGE_SIZE = 50;

type ConversationId = `cnv_${string}`;

/** The open runs of `conversations.get` as the transcript tracks them. */
function openRuns(runs: readonly RunView[]): Transcript['runs'] {
  const tracked: Transcript['runs'] = {};
  for (const run of runs) {
    tracked[run.id] = {
      state: run.state,
      modelOpen: false,
      toolOpen: false,
      ran: run.state !== 'queued',
      ...(run.holdReason ? { holdReason: run.holdReason } : {}),
      ...(run.holdUntil ? { holdUntil: run.holdUntil } : {}),
      ...(run.inputMessageId ? { inputMessageId: run.inputMessageId } : {}),
    };
  }
  return tracked;
}

/**
 * Opens a conversation (L06 §3.1): the newest page of `messages.list` and the conversation's own
 * settings and open runs. The transcript then follows `sessions.events` from the page's read point
 * (`asOf`), so nothing is missed or shown twice. Rejects with the Core's error.
 */
export async function loadTranscript(screenId: string, fallback: ComposerSettings): Promise<void> {
  const coreId = coreEntityId('cnv', screenId) as ConversationId;
  dropQueuedChat(screenId);
  const [page, detail] = await Promise.all([
    readQuery('messages.list', { conversationId: coreId, limit: PAGE_SIZE }),
    readQuery('conversations.get', { id: coreId }),
  ]);
  const row = detail.conversation;
  const transcript: Transcript = {
    ...emptyTranscript(coreId, page),
    runs: openRuns(detail.runs),
    queuePaused: row.queueState === 'paused_after_failure',
  };
  useChatStore.getState().seed(screenId, {
    coreId,
    transcript,
    composer: {
      modelId: row.modelId ? legacyModelId(row.modelId) : fallback.modelId,
      effort: row.effort ?? fallback.effort,
      permissionMode: row.permissionMode ?? fallback.permissionMode,
    },
    nextCursor: page.nextCursor,
    queuePaused: row.queueState === 'paused_after_failure',
    ...(row.autoCompact !== 'inherit' ? { autoCompact: row.autoCompact } : {}),
  });
}

/** Older messages when the top of the transcript is reached (`before` = the page's `nextCursor`). */
export async function loadOlder(screenId: string): Promise<void> {
  const store = useChatStore.getState();
  const chat = store.chats[screenId];
  if (!chat || chat.nextCursor === null || chat.loadingOlder) return;
  store.setLoadingOlder(screenId, true);
  try {
    const page = await readQuery('messages.list', {
      conversationId: chat.coreId as ConversationId,
      before: chat.nextCursor,
      limit: PAGE_SIZE,
    });
    useChatStore.getState().prependOlder(screenId, page.items, page.nextCursor);
  } catch {
    useChatStore.getState().setLoadingOlder(screenId, false);
  }
}

/**
 * Loads older pages until the message is in the transcript (a search hit above the first page,
 * L06 §3.1). Resolves false when the conversation has no such message in what it can read.
 */
export async function loadUntil(screenId: string, messageId: string): Promise<boolean> {
  for (let page = 0; page < 40; page += 1) {
    const chat = useChatStore.getState().chats[screenId];
    if (!chat) return false;
    if (chat.messages.some((message) => message.id === messageId)) return true;
    if (chat.nextCursor === null) return false;
    await loadOlder(screenId);
  }
  return false;
}
