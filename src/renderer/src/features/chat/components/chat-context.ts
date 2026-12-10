import { createContext, use } from 'react';
import type {
  Agent,
  ContextUsage,
  Conversation,
  Provider,
  Repo,
  SlashCommand,
  SourceControlState,
  Worktree,
} from '@/domain';
import type { ReplyScript } from '../store/chat-store';

export interface ChatContextValue {
  conversation: Conversation;
  /** Every agent in the workspace. */
  agents: Agent[];
  /** Agents taking part in this conversation. */
  members: Agent[];
  /** The agent the conversation is with (dm/session) or its lead (channel). */
  lead?: Agent;
  agentById: (id: string | undefined) => Agent | undefined;
  commands: SlashCommand[];
  providers: Provider[];
  repo?: Repo;
  worktree?: Worktree;
  sourceControl?: SourceControlState;
  /** Context-window snapshot of the lead agent, as loaded. Use `useConversationContext` for live values. */
  contextUsage?: ContextUsage;
  /** Paths offered by the @ menu in sessions. */
  files: string[];
  /** The canned reply the simulated agent gives to a message. */
  replyTo: (text: string) => ReplyScript;
  /** Where an agent's avatar or name leads (its direct chat); undefined in its own chat. */
  agentHref: (agentId: string) => string | undefined;
}

export const ChatContext = createContext<ChatContextValue | null>(null);

export function useChat(): ChatContextValue {
  const value = use(ChatContext);
  if (!value) throw new Error('useChat must be used inside <ChatContext>.');
  return value;
}
