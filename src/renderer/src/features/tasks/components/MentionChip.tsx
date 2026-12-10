import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { mentionHref } from '../lib/mentions';

export interface MentionChipProps {
  agentId: string;
  children: ReactNode;
}

/** A mention: quietly highlighted text that opens the agent's chat. */
export function MentionChip({ agentId, children }: MentionChipProps) {
  return (
    <Link
      to={mentionHref(agentId)}
      className="rounded-xs bg-info-soft px-0.5 font-medium text-info no-underline outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
    >
      {children}
    </Link>
  );
}
