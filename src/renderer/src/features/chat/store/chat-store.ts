import { create } from 'zustand';
import type {
  AutoCompactSetting,
  ComposerSettings,
  Message,
  MessageAttachment,
  MessageBlock,
  ToolCall,
} from '@/domain';
import { useAgentLiveStore, type AgentLive } from '@/shared/agents';
import type { ContextAdjustments } from '../lib/context-usage';

/** Timings of the simulated agent. Exported for tests. */
export const THINK_MS = 900;
export const TOOL_STEP_MS = 700;
export const TOKEN_MS = 38;

export type Attachment = MessageAttachment;

/** What the simulated agent will do in reply. */
export interface ReplyScript {
  agentId: string;
  text: string;
  /** Tool calls played one by one in a running work row before the text. */
  calls?: ToolCall[];
  /** Blocks appended once the text has finished streaming. */
  after?: MessageBlock[];
}

export interface OutgoingMessage {
  text: string;
  attachments?: Attachment[];
  replyToId?: string;
  /** Agents mentioned from outside the conversation: each joins with a quiet system line. */
  bringIn?: string[];
}

export interface QueuedMessage {
  id: string;
  message: OutgoingMessage;
  script: ReplyScript;
}

export type ChatPhase = 'idle' | 'thinking' | 'working' | 'streaming';

export interface ConversationChat {
  messages: Message[];
  phase: ChatPhase;
  /** Agent producing the current reply. */
  activeAgentId?: string;
  streamingId?: string;
  queue: QueuedMessage[];
  draft: string;
  replyToId?: string;
  composer: ComposerSettings;
  /** Live changes to the loaded context snapshot (new messages, compactions, setting). */
  context: ContextAdjustments;
  /** Agents brought in by an @mention after the conversation loaded. */
  joined: string[];
}

interface ChatState {
  chats: Record<string, ConversationChat>;
  /** Loads a conversation once; later calls keep the live state. */
  seed: (conversationId: string, messages: Message[], composer: ComposerSettings) => void;
  /** Sends now, or queues when the agent is busy. */
  send: (conversationId: string, message: OutgoingMessage, script: ReplyScript) => void;
  /** Sends a queued message right away if the agent is idle. */
  sendQueued: (conversationId: string, queuedId: string) => void;
  removeQueued: (conversationId: string, queuedId: string) => void;
  /** Regenerates an agent message. */
  retry: (conversationId: string, messageId: string, script: ReplyScript) => void;
  stop: (conversationId: string) => void;
  updateBlock: (
    conversationId: string,
    messageId: string,
    blockIndex: number,
    next: MessageBlock,
  ) => void;
  toggleReaction: (conversationId: string, messageId: string, emoji: string) => void;
  deleteMessage: (conversationId: string, messageId: string) => void;
  clear: (conversationId: string) => void;
  setDraft: (conversationId: string, draft: string) => void;
  setReplyTo: (conversationId: string, messageId: string | undefined) => void;
  setComposer: (conversationId: string, patch: Partial<ComposerSettings>) => void;
  setAutoCompact: (conversationId: string, value: AutoCompactSetting) => void;
  /** Summarises the thread: message tokens drop to `messageTokens`. */
  compactContext: (conversationId: string, messageTokens: number) => void;
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
let sequence = 0;
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++sequence}`;

function schedule(conversationId: string, ms: number, run: () => void) {
  clearTimeout(timers.get(conversationId));
  timers.set(
    conversationId,
    setTimeout(() => {
      timers.delete(conversationId);
      run();
    }, ms),
  );
}

/** How long a finished reply shows `success` before the agent rests (idle). */
export const SETTLE_MS = 2400;
const settling = new Map<string, ReturnType<typeof setTimeout>>();

/** The replying agent's live state: every avatar of it follows, in the sidebar too. */
const setAgentLive = (agentId: string | undefined, next: AgentLive | null) => {
  if (!agentId) return;
  clearTimeout(settling.get(agentId));
  settling.delete(agentId);
  const live = useAgentLiveStore.getState();
  if (next) live.setLive(agentId, next);
  else live.clearLive(agentId);
};

/**
 * A reply ended: the agent shows `success` for a moment, then rests as idle. It keeps a live entry
 * instead of falling back to its stored mood, which may be a busy one and would read as a jump.
 * The activity simulator treats these resting entries as free and picks the agent up from there.
 */
const settleAgent = (agentId: string | undefined) => {
  if (!agentId) return;
  const done: AgentLive = { mood: 'success', activity: null };
  setAgentLive(agentId, done);
  settling.set(
    agentId,
    setTimeout(() => {
      settling.delete(agentId);
      const store = useAgentLiveStore.getState();
      if (store.live[agentId] === done) store.setLive(agentId, { mood: 'idle', activity: null });
    }, SETTLE_MS),
  );
};

/** One line for a running tool call, e.g. "Read src/checkout/validators.ts". */
export const callLine = (call: ToolCall) => `${call.label} ${call.target ?? ''}`.trim();

/** Splits text into word + following whitespace tokens. */
export function tokenize(text: string): string[] {
  return text.match(/\S+\s*|\s+/g) ?? [];
}

export const useChatStore = create<ChatState>()((set, get) => {
  const patchChat = (id: string, patch: (chat: ConversationChat) => Partial<ConversationChat>) =>
    set((state) => {
      const chat = state.chats[id];
      if (!chat) return state;
      return { chats: { ...state.chats, [id]: { ...chat, ...patch(chat) } } };
    });

  const patchMessage = (id: string, messageId: string, patch: (message: Message) => Message) =>
    patchChat(id, (chat) => ({
      messages: chat.messages.map((message) =>
        message.id === messageId ? patch(message) : message,
      ),
    }));

  const finish = (id: string) => {
    settleAgent(get().chats[id]?.activeAgentId);
    patchChat(id, () => ({ phase: 'idle', streamingId: undefined, activeAgentId: undefined }));
    const next = get().chats[id]?.queue[0];
    if (next) {
      patchChat(id, (chat) => ({ queue: chat.queue.slice(1) }));
      deliver(id, next.message, next.script);
    }
  };

  const streamText = (id: string, messageId: string, script: ReplyScript) => {
    const tokens = tokenize(script.text);
    setAgentLive(script.agentId, { mood: 'speaking', activity: null });
    patchChat(id, () => ({ phase: 'streaming' }));
    patchMessage(id, messageId, (message) => ({
      ...message,
      blocks: [...message.blocks, { type: 'text', markdown: '' }],
    }));
    const step = (index: number) => {
      if (index >= tokens.length) {
        patchMessage(id, messageId, (message) => ({
          ...message,
          streaming: false,
          blocks: [...message.blocks, ...(script.after ?? [])],
        }));
        finish(id);
        return;
      }
      patchMessage(id, messageId, (message) => {
        const blocks = [...message.blocks];
        const last = blocks.at(-1);
        if (last?.type === 'text')
          blocks[blocks.length - 1] = { ...last, markdown: last.markdown + tokens[index] };
        return { ...message, blocks };
      });
      schedule(id, TOKEN_MS, () => step(index + 1));
    };
    step(0);
  };

  const playCalls = (id: string, messageId: string, script: ReplyScript) => {
    const calls = script.calls ?? [];
    const step = (done: number) => {
      patchMessage(id, messageId, (message) => ({
        ...message,
        blocks: message.blocks.map((block) =>
          block.type === 'work'
            ? {
                ...block,
                status: done >= calls.length ? 'done' : 'running',
                durationSeconds: Math.max(1, Math.round((done * TOOL_STEP_MS) / 1000)),
                calls: calls
                  .slice(0, done + 1)
                  .map((call, i) =>
                    i < done
                      ? { ...call, status: call.status === 'running' ? 'done' : call.status }
                      : { ...call, status: 'running' },
                  ),
              }
            : block,
        ),
      }));
      if (done >= calls.length) {
        streamText(id, messageId, script);
        return;
      }
      setAgentLive(script.agentId, { mood: 'working', activity: callLine(calls[done]!) });
      schedule(id, TOOL_STEP_MS, () => step(done + 1));
    };
    step(0);
  };

  const startReply = (id: string, script: ReplyScript) => {
    setAgentLive(script.agentId, { mood: 'thinking', activity: null });
    patchChat(id, () => ({ phase: 'thinking', activeAgentId: script.agentId }));
    schedule(id, THINK_MS, () => {
      const message: Message = {
        id: uid('msg'),
        conversationId: id,
        author: { kind: 'agent', agentId: script.agentId },
        createdAt: new Date().toISOString(),
        blocks: script.calls?.length
          ? [{ type: 'work', status: 'running', durationSeconds: 0, calls: [] }]
          : [],
        streaming: true,
      };
      patchChat(id, (chat) => ({
        messages: [...chat.messages, message],
        streamingId: message.id,
        phase: script.calls?.length ? 'working' : 'streaming',
      }));
      if (script.calls?.length) playCalls(id, message.id, script);
      else streamText(id, message.id, script);
    });
  };

  const deliver = (id: string, outgoing: OutgoingMessage, script: ReplyScript) => {
    const message: Message = {
      id: uid('msg'),
      conversationId: id,
      author: { kind: 'user' },
      createdAt: new Date().toISOString(),
      blocks: outgoing.text.trim() ? [{ type: 'text', markdown: outgoing.text.trim() }] : [],
      attachments: outgoing.attachments?.length ? outgoing.attachments : undefined,
      replyToId: outgoing.replyToId,
    };
    const joined = get().chats[id]?.joined ?? [];
    const fresh = [...new Set(outgoing.bringIn ?? [])].filter(
      (agentId) => !joined.includes(agentId),
    );
    const notices: Message[] = fresh.map((agentId) => ({
      id: uid('notice'),
      conversationId: id,
      author: { kind: 'system' },
      createdAt: message.createdAt,
      blocks: [],
      notice: { kind: 'agent-joined', agentId },
    }));
    patchChat(id, (chat) => ({
      messages: [...chat.messages, message, ...notices],
      joined: [...chat.joined, ...fresh],
    }));
    startReply(id, script);
  };

  return {
    chats: {},

    seed: (id, messages, composer) =>
      set((state) =>
        state.chats[id]
          ? state
          : {
              chats: {
                ...state.chats,
                [id]: {
                  messages,
                  phase: 'idle',
                  queue: [],
                  draft: '',
                  composer,
                  context: { baseCount: messages.length },
                  joined: [],
                },
              },
            },
      ),

    send: (id, outgoing, script) => {
      const chat = get().chats[id];
      if (!chat) return;
      if (chat.phase !== 'idle') {
        patchChat(id, (current) => ({
          queue: [...current.queue, { id: uid('queued'), message: outgoing, script }],
        }));
        return;
      }
      deliver(id, outgoing, script);
    },

    sendQueued: (id, queuedId) => {
      const chat = get().chats[id];
      const queued = chat?.queue.find((item) => item.id === queuedId);
      if (!chat || !queued || chat.phase !== 'idle') return;
      patchChat(id, (current) => ({ queue: current.queue.filter((item) => item.id !== queuedId) }));
      deliver(id, queued.message, queued.script);
    },

    removeQueued: (id, queuedId) =>
      patchChat(id, (chat) => ({ queue: chat.queue.filter((item) => item.id !== queuedId) })),

    retry: (id, messageId, script) => {
      const chat = get().chats[id];
      if (!chat || chat.phase !== 'idle') return;
      patchChat(id, (current) => ({
        messages: current.messages.filter((m) => m.id !== messageId),
      }));
      startReply(id, script);
    },

    stop: (id) => {
      clearTimeout(timers.get(id));
      timers.delete(id);
      const chat = get().chats[id];
      if (!chat) return;
      const streamingId = chat.streamingId;
      if (streamingId) {
        patchMessage(id, streamingId, (message) => ({
          ...message,
          streaming: false,
          blocks: message.blocks
            .filter((block) => !(block.type === 'text' && block.markdown.trim() === ''))
            .map((block) =>
              block.type === 'work'
                ? {
                    ...block,
                    status: 'done',
                    calls: block.calls.map((call) =>
                      call.status === 'running'
                        ? { ...call, status: 'failed', output: 'Stopped' }
                        : call,
                    ),
                  }
                : block,
            ),
        }));
      }
      setAgentLive(
        chat.activeAgentId,
        chat.activeAgentId ? { mood: 'idle', activity: null } : null,
      );
      patchChat(id, () => ({ phase: 'idle', streamingId: undefined, activeAgentId: undefined }));
    },

    updateBlock: (id, messageId, blockIndex, next) =>
      patchMessage(id, messageId, (message) => ({
        ...message,
        blocks: message.blocks.map((block, index) => (index === blockIndex ? next : block)),
      })),

    toggleReaction: (id, messageId, emoji) =>
      patchMessage(id, messageId, (message) => {
        const reactions = message.reactions ?? [];
        const existing = reactions.find((reaction) => reaction.emoji === emoji);
        let next;
        if (!existing) next = [...reactions, { emoji, count: 1, mine: true }];
        else if (existing.mine)
          next = reactions
            .map((r) => (r.emoji === emoji ? { ...r, count: r.count - 1, mine: false } : r))
            .filter((r) => r.count > 0);
        else
          next = reactions.map((r) =>
            r.emoji === emoji ? { ...r, count: r.count + 1, mine: true } : r,
          );
        return { ...message, reactions: next };
      }),

    deleteMessage: (id, messageId) =>
      patchChat(id, (chat) => ({ messages: chat.messages.filter((m) => m.id !== messageId) })),

    clear: (id) => {
      get().stop(id);
      patchChat(id, (chat) => ({
        messages: [],
        queue: [],
        replyToId: undefined,
        context: { ...chat.context, messageTokens: 0, baseCount: 0 },
      }));
    },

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
  };
});

/** Test helper: forget every conversation and cancel timers. */
export function resetChatStore() {
  timers.forEach((timer) => clearTimeout(timer));
  timers.clear();
  settling.forEach((timer) => clearTimeout(timer));
  settling.clear();
  for (const chat of Object.values(useChatStore.getState().chats))
    setAgentLive(chat.activeAgentId, null);
  useChatStore.setState({ chats: {} });
}
