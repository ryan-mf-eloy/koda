import { useMemo } from 'react';
import type {
  Agent,
  ContextUsage,
  Conversation,
  Provider,
  Repo,
  SlashCommand,
  SourceControlState,
} from '@/domain';
import { cannedReply } from '../lib/canned-replies';
import { useChatStore } from '../store/chat-store';
import { ChatContext, type ChatContextValue } from './chat-context';
import { ComposerDock } from './composer/ComposerDock';
import { EmptyConversation } from './EmptyConversation';
import { ChatHeader } from './header/ChatHeader';
import { ChatRightPanel } from './panel/ChatRightPanel';
import { Transcript } from './transcript/Transcript';

const commonFiles = [
  'package.json',
  'README.md',
  'src/checkout/promo.ts',
  'src/checkout/total.ts',
  'src/tax/rules.ts',
];

export interface ChatViewProps {
  conversation: Conversation;
  agents: Agent[];
  commands: SlashCommand[];
  providers: Provider[];
  repos: Repo[];
  sourceControl?: SourceControlState;
  contextUsage?: ContextUsage;
}

/** The loaded chat: header, transcript (or empty state), composer and right panel. */
export function ChatView({
  conversation,
  agents,
  commands,
  providers,
  repos,
  sourceControl,
  contextUsage,
}: ChatViewProps) {
  const value = useMemo<ChatContextValue>(() => {
    const byId = new Map(agents.map((agent) => [agent.id, agent]));
    const members = conversation.agentIds.flatMap((id) => byId.get(id) ?? []);
    const worktree = repos
      .flatMap((repo) => repo.worktrees)
      .find((w) => w.id === conversation.worktreeId);
    const repo = repos.find((r) => r.id === worktree?.repoId);
    const files = [
      ...new Set([...(sourceControl?.changes.map((change) => change.path) ?? []), ...commonFiles]),
    ];
    return {
      conversation,
      agents,
      members,
      lead: byId.get(conversation.leadAgentId ?? conversation.agentIds[0] ?? ''),
      agentById: (id) => (id ? byId.get(id) : undefined),
      commands,
      providers,
      repo,
      worktree,
      sourceControl,
      contextUsage,
      files: conversation.kind === 'session' ? files : [],
      replyTo: (text) => cannedReply(conversation, agents, text),
    };
  }, [conversation, agents, commands, providers, repos, sourceControl, contextUsage]);

  const empty = useChatStore((state) => {
    const chat = state.chats[conversation.id];
    return !chat || (chat.messages.length === 0 && chat.phase === 'idle');
  });

  return (
    <ChatContext value={value}>
      <div className="flex h-full min-h-0 flex-col bg-canvas">
        <ChatHeader />
        <div className="relative flex min-h-0 flex-1 flex-col">
          {empty ? <EmptyConversation /> : <Transcript />}
        </div>
        <ComposerDock />
        <ChatRightPanel />
      </div>
    </ChatContext>
  );
}
