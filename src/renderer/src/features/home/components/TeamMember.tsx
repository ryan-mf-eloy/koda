import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { AgentAvatar } from '@/design-system/mascots';
import { Tooltip } from '@/design-system/primitives';
import type { AgentNow } from '../lib/summary';

export interface TeamMemberProps {
  entry: AgentNow;
  size: 'lg' | 'md';
}

/** One live mascot of the team row. Opens the agent's chat. */
export function TeamMember({ entry, size }: TeamMemberProps) {
  const { t } = useTranslation('home');
  const { agent, state } = entry;
  const label = t('agents.openChat', { name: agent.name, state: t(`agents.state.${state}`) });

  return (
    <Tooltip content={label} side="bottom">
      <Link
        to={`/chat/dm-${agent.id}`}
        aria-label={label}
        className="flex rounded-lg p-1 transition-colors duration-(--duration-fast) ease-out outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
      >
        <AgentAvatar
          agent={agent}
          size={size}
          label={null}
          ringClassName="ring-surface"
          surfaceClassName="bg-surface"
        />
      </Link>
    </Tooltip>
  );
}
