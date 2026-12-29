import { createContext, use } from 'react';
import type { QueryResult } from '@/services';
import type {
  Agent,
  Conversation,
  Provider,
  Repo,
  SlashCommand,
  SourceControlState,
  Worktree,
} from '@/domain';

export interface ChatContextValue {
  conversation: Conversation;
  readOnly?: boolean;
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
  sourceControl?: Pick<SourceControlState, 'changes'> & { truncated?: boolean };
  sourceQuery?: Pick<QueryResult<unknown>, 'status' | 'error' | 'refetch'>;
  /** Paths offered by the @ menu in sessions. */
  files: string[];
  /** Where an agent's avatar or name leads (its direct chat); undefined in its own chat. */
  agentHref: (agentId: string) => string | undefined;
}

export const ChatContext = createContext<ChatContextValue | null>(null);

export function useChat(): ChatContextValue {
  const value = use(ChatContext);
  if (!value) throw new Error('useChat must be used inside <ChatContext>.');
  return value;
}
