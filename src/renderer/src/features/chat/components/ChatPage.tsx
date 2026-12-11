import { CodeXml, Hash, MessageSquare } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { Mascot } from '@/design-system/mascots';
import { EmptyState } from '@/design-system/primitives';
import type { ComposerSettings, Conversation, Agent } from '@/domain';
import {
  loadAgentViews,
  loadConversationView,
  loadConversationViews,
  loadProviderViews,
  services,
  useResource,
} from '@/services';
import { usePageTab } from '@/shared/layout';
import { useChatStore } from '../store/chat-store';
import { ChatSkeleton } from './ChatSkeleton';
import { ChatView } from './ChatView';

function defaultComposer(conversation: Conversation, agents: Agent[]): ComposerSettings {
  const lead = agents.find(
    (agent) => agent.id === (conversation.leadAgentId ?? conversation.agentIds[0]),
  );
  return {
    modelId: conversation.modelId ?? lead?.modelId ?? 'claude-opus-5-5',
    effort: lead?.effort ?? 'medium',
    permissionMode: conversation.kind === 'session' ? 'auto-edit' : 'ask',
  };
}

async function loadChat(conversationId: string) {
  const [conversation, agents, messages, commands, providers, repos, contextUsage, conversations] =
    await Promise.all([
      loadConversationView(conversationId),
      loadAgentViews(),
      services.chat.messages(conversationId),
      services.chat.slashCommands(),
      loadProviderViews().catch(() => []),
      services.code.repos(),
      services.chat.contextUsage(conversationId),
      loadConversationViews(),
    ]);
  const sourceControl = conversation?.worktreeId
    ? await services.code.sourceControl(conversation.worktreeId)
    : undefined;
  if (conversation) {
    useChatStore.getState().seed(conversationId, messages, defaultComposer(conversation, agents));
  }
  return {
    conversation,
    agents,
    commands,
    providers,
    repos,
    sourceControl,
    contextUsage,
    conversations,
  };
}

const kindIcon = {
  dm: <MessageSquare strokeWidth={1.75} />,
  channel: <Hash strokeWidth={1.75} />,
  session: <CodeXml strokeWidth={1.75} />,
} as const;

/** `/chat/:conversationId` — a dm, a channel or a coding session. */
export function ChatPage() {
  const { t } = useTranslation('chat');
  const { conversationId = '' } = useParams();
  const data = useResource(() => loadChat(conversationId), [conversationId]);
  const conversation = data.data?.conversation;

  usePageTab({
    title: conversation
      ? conversation.kind === 'channel'
        ? `#${conversation.title}`
        : conversation.title
      : t('title'),
    icon: kindIcon[conversation?.kind ?? 'dm'],
  });

  if (data.status === 'loading') return <ChatSkeleton />;
  if (data.status === 'error' || !conversation) {
    return (
      <div className="flex h-full items-center justify-center">
        <EmptyState
          icon={
            <Mascot
              spec={{ seed: 'lost', shape: 'bean', hue: 'sky', accessory: 'none' }}
              mood="sleeping"
              size="xl"
            />
          }
          title={t('notFound.title')}
          description={t('notFound.description')}
        />
      </div>
    );
  }
  return <ChatView key={conversation.id} {...data.data} conversation={conversation} />;
}
