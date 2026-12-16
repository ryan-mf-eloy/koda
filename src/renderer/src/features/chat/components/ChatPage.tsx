import { CodeXml, Hash, MessageSquare } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { Mascot } from '@/design-system/mascots';
import { EmptyState, toast } from '@/design-system/primitives';
import type { ComposerSettings, Conversation, Agent } from '@/domain';
import {
  chatRoute,
  errorCode,
  isLegacyUnavailable,
  loadAgentViews,
  loadConversationView,
  loadConversationViews,
  loadProviderViews,
  services,
  useResource,
} from '@/services';
import { usePageTab } from '@/shared/layout';
import { loadTranscript } from '../store/chat-load';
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

/** A screen's extra data that the Core does not serve yet is left out, not faked (L30 §5.3). */
function optional<T>(load: Promise<T>, fallback: T): Promise<T> {
  return load.catch((error: unknown) => {
    if (isLegacyUnavailable(error) || errorCode(error) === 'rpc.not_found') return fallback;
    throw error;
  });
}

async function loadChat(conversationId: string) {
  const [conversation, agents] = await Promise.all([
    loadConversationView(conversationId),
    loadAgentViews(),
  ]);
  if (!conversation) return undefined;
  await loadTranscript(conversationId, defaultComposer(conversation, agents));
  const [commands, providers, repos, contextUsage, conversations] = await Promise.all([
    optional(services.chat.slashCommands(conversationId), []),
    loadProviderViews().catch(() => []),
    optional(services.code.repos(), []),
    optional(services.chat.contextUsage(conversationId), undefined),
    loadConversationViews(),
  ]);
  const sourceControl = conversation?.worktreeId
    ? await optional(services.code.sourceControl(conversation.worktreeId), undefined)
    : undefined;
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

/** The Core serves no `messages.list` yet (a build ahead of its Core): "Coming soon", not "lost". */
const isUnavailable = (error: unknown) =>
  isLegacyUnavailable(error) || errorCode(error) === 'rpc.not_found';

const kindIcon = {
  dm: <MessageSquare strokeWidth={1.75} />,
  channel: <Hash strokeWidth={1.75} />,
  session: <CodeXml strokeWidth={1.75} />,
} as const;

function MissingConversation({ id }: { id: string }) {
  const { t } = useTranslation('chat');
  const navigate = useNavigate();
  const linked = Boolean(chatRoute(`koda://chat/${id}`));
  useEffect(() => {
    if (!linked) return;
    toast({ id: 'missing-conversation', title: t('notFound.title'), tone: 'warning' });
    void navigate('/home', { replace: true });
  }, [linked, navigate, t]);
  return linked ? null : <ConversationNotFound />;
}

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
  if (data.status === 'error' && isUnavailable(data.error)) {
    return (
      <div className="flex h-full items-center justify-center">
        <EmptyState title={t('common:coming_soon')} />
      </div>
    );
  }
  if (data.status === 'error') return <ConversationNotFound />;
  if (!data.data) return <MissingConversation id={conversationId} />;
  return <ChatView key={data.data.conversation.id} {...data.data} />;
}

function ConversationNotFound() {
  const { t } = useTranslation('chat');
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
