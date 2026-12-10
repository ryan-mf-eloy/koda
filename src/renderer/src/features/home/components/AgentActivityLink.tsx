import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { cn } from '@/shared/lib/cn';
import type { AgentNow } from '../lib/summary';
import { rowLink } from '../lib/styles';

export interface AgentActivityLinkProps {
  entry: AgentNow;
}

const stateText = {
  'needs-you': 'font-medium text-fg',
  failed: 'font-medium text-danger',
  working: 'text-fg-muted',
  resting: 'text-fg-muted',
} as const;

/** `Rune  Running the checkout e2e suite   Working` — opens the agent's chat. */
export function AgentActivityLink({ entry }: AgentActivityLinkProps) {
  const { t } = useTranslation('home');
  const { agent, activity, state } = entry;
  const stateLabel = t(`agents.state.${state}`);

  return (
    <Link to={`/chat/dm-${agent.id}`} className={rowLink}>
      <span className="w-14 shrink-0 truncate font-medium text-fg">{agent.name}</span>
      <span className="min-w-0 flex-1 truncate text-fg-secondary">{activity ?? stateLabel}</span>
      <span className={cn('shrink-0 text-xs', stateText[state])}>{stateLabel}</span>
    </Link>
  );
}
