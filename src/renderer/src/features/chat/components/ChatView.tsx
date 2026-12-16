import { ConversationTaint } from './ConversationTaint';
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
import { agentHref } from '../lib/agent-links';
import { linkMentions, mentionId } from '../lib/mentions';
import { MentionsContext, type MentionsValue } from './blocks';
import { useChatStore } from '../store/chat-store';
import { ChatContext, type ChatContextValue } from './chat-context';
import { ChatSession } from './ChatSession';
import { ComposerDock } from './composer/ComposerDock';
import { ChatHeader } from './header/ChatHeader';
import { ChatRightPanel } from './panel/ChatRightPanel';
import { Mention } from './transcript/Mention';
import { LinkedHistory } from './transcript/LinkedHistory';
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
  /** Every conversation in the workspace (to find an agent's direct chat). */
  conversations: Conversation[];
}

const NO_JOINED: string[] = [];

/** The loaded chat: header, transcript (or empty state), composer and right panel. */
export function ChatView({
  conversation,
  agents,
  commands,
  providers,
  repos,
  sourceControl,
  contextUsage,
  conversations,
}: ChatViewProps) {
  const joined = useChatStore((state) => state.chats[conversation.id]?.joined ?? NO_JOINED);
  const value = useMemo<ChatContextValue>(() => {
    const byId = new Map(agents.map((agent) => [agent.id, agent]));
    const memberIds = [...new Set([...conversation.agentIds, ...joined])];
    const members = memberIds.flatMap((id) => byId.get(id) ?? []);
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
      agentHref: (id) => agentHref(id, conversation, conversations),
    };
  }, [
    conversation,
    agents,
    commands,
    providers,
    repos,
    sourceControl,
    contextUsage,
    conversations,
    joined,
  ]);

  const mentions = useMemo<MentionsValue>(
    () => ({
      link: (markdown) => linkMentions(markdown, agents),
      render: (href, children) => {
        const id = mentionId(href);
        return id ? <Mention agentId={id}>{children}</Mention> : null;
      },
    }),
    [agents],
  );

  const empty = useChatStore((state) => {
    const chat = state.chats[conversation.id];
    return !chat || (chat.messages.length === 0 && chat.phase === 'idle');
  });

  return (
    <ChatContext value={value}>
      <MentionsContext value={mentions}>
        <div className="flex h-full min-h-0 flex-col bg-canvas">
          <ChatSession conversationId={conversation.id} />
          <LinkedHistory>
            <ChatHeader />
            <div className="relative flex min-h-0 flex-1 flex-col">
              <ConversationTaint conversationId={conversation.id}>
                <Transcript empty={empty} />
              </ConversationTaint>
            </div>
            <ComposerDock />
            <ChatRightPanel />
          </LinkedHistory>
        </div>
      </MentionsContext>
    </ChatContext>
  );
}
