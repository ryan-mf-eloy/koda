import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { AgentAvatar } from '@/design-system/mascots';
import { SectionHeader, Tag } from '@/design-system/primitives';
import { useChat } from '../chat-context';
import { AgentActivityLine } from '../header/AgentActivityLine';
import { SharedFiles } from './SharedFiles';

/** Channel side panel: who is here and what has been shared. */
export function ChannelPanel() {
  const { t } = useTranslation('chat');
  const { conversation, members, agentHref } = useChat();

  return (
    <div className="flex flex-col gap-5 p-3">
      <section className="flex flex-col gap-0.5">
        <SectionHeader title={t('panel.members')} count={members.length} />
        {members.map((agent) => (
          <Link
            key={agent.id}
            to={agentHref(agent.id) ?? `/agents/${agent.id}`}
            className="flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-hover"
          >
            <span className="sr-only">{t('agent.openChatPrefix')}</span>
            <AgentAvatar agent={agent} size="md" ringClassName="ring-surface" label={null} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex items-center gap-1.5 text-sm font-medium text-fg">
                {agent.name}
                {agent.id === conversation.leadAgentId ? (
                  <Tag size="sm">{t('header.lead')}</Tag>
                ) : null}
              </span>
              <AgentActivityLine
                agent={agent}
                fallback={(mood) => t(`common:mood.${mood}`)}
                className="text-xs text-fg-muted"
              />
            </span>
          </Link>
        ))}
      </section>
      <SharedFiles />
    </div>
  );
}
