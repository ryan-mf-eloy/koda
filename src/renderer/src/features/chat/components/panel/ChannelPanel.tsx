import { FileText, Image, Link2 } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { AgentAvatar } from '@/design-system/mascots';
import { SectionHeader, Tag } from '@/design-system/primitives';
import type { Message } from '@/domain';
import { formatBytes, formatRelative } from '@/shared/lib/format';
import { useReducedMotion } from '@/shared/preferences';
import { revealMessage } from '../model';
import { useChatStore } from '../model';
import { useChat } from '../chat-context';
import { sharedFiles } from './shared-files';

const EMPTY: Message[] = [];
const icons = { file: FileText, image: Image, link: Link2 } as const;

/** Channel side panel: who is here and what has been shared. */
export function ChannelPanel() {
  const { t, i18n } = useTranslation('chat');
  const { conversation, members } = useChat();
  const reduced = useReducedMotion();
  const messages = useChatStore((state) => state.chats[conversation.id]?.messages ?? EMPTY);
  const files = useMemo(() => sharedFiles(messages), [messages]);

  return (
    <div className="flex flex-col gap-5 p-3">
      <section className="flex flex-col gap-0.5">
        <SectionHeader title={t('panel.members')} count={members.length} />
        {members.map((agent) => (
          <Link
            key={agent.id}
            to={`/agents/${agent.id}`}
            className="flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-hover"
          >
            <AgentAvatar agent={agent} size="md" ringClassName="ring-surface" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex items-center gap-1.5 text-sm font-medium text-fg">
                {agent.name}
                {agent.id === conversation.leadAgentId ? (
                  <Tag size="sm">{t('header.lead')}</Tag>
                ) : null}
              </span>
              <span className="truncate text-xs text-fg-muted">
                {agent.activity ?? t(`common:mood.${agent.mood}`)}
              </span>
            </span>
          </Link>
        ))}
      </section>
      <section className="flex flex-col gap-0.5">
        <SectionHeader title={t('panel.sharedFiles')} count={files.length} />
        {files.length === 0 ? (
          <p className="px-2 py-3 text-xs text-fg-muted">{t('panel.noFiles')}</p>
        ) : (
          files.map((file) => {
            const Icon = icons[file.kind];
            return (
              <button
                key={file.id}
                type="button"
                onClick={() => revealMessage(file.messageId, reduced)}
                className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-hover"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-hover text-fg-muted">
                  <Icon strokeWidth={1.75} className="size-3.5" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm text-fg">{file.name}</span>
                  <span className="truncate text-xs text-fg-muted">
                    {[
                      file.detail,
                      file.sizeBytes ? formatBytes(file.sizeBytes) : null,
                      formatRelative(file.at, new Date(), i18n.language),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
              </button>
            );
          })
        )}
      </section>
    </div>
  );
}
