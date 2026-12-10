import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { cn } from '@/shared/lib/cn';
import { useChat } from '../chat-context';

export interface MentionProps {
  agentId: string;
  children: ReactNode;
}

const chip =
  'rounded-sm bg-info-soft px-0.5 font-medium text-info decoration-info/40 underline-offset-2';

/** `@Nova` in a message: a quiet highlight that opens the agent's chat. */
export function Mention({ agentId, children }: MentionProps) {
  const { t } = useTranslation('chat');
  const { agentById, agentHref } = useChat();
  const agent = agentById(agentId);
  const href = agentHref(agentId);
  if (!agent || !href) return <span className={chip}>{children}</span>;
  return (
    <Link
      to={href}
      aria-label={t(href.startsWith('/chat/') ? 'agent.openChat' : 'agent.openPage', {
        name: agent.name,
      })}
      className={cn(chip, 'transition-colors duration-(--duration-fast) hover:underline')}
    >
      {children}
    </Link>
  );
}
