import type { ReviewComment } from '@/domain';
import { Avatar } from '@/design-system/primitives';
import { AgentAvatar } from '@/design-system/mascots';
import { useAgents } from '../../hooks/use-agents';

export interface AuthorAvatarProps {
  author: ReviewComment['author'] | { name: string; kind: 'human' | 'agent'; agentId?: string };
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

const humanSize = { xs: 'xs', sm: 'sm', md: 'md' } as const;

/** An agent's mascot or a person's initials, sized for rows and comments. */
export function AuthorAvatar({ author, size = 'sm', className }: AuthorAvatarProps) {
  const { byId, byName } = useAgents();
  const agent =
    (author.agentId ? byId.get(author.agentId) : undefined) ??
    byName.get(author.name.toLowerCase());
  if (agent) {
    return (
      <AgentAvatar
        agent={agent}
        size={size}
        showStatus={false}
        animated={false}
        className={className}
      />
    );
  }
  return <Avatar name={author.name} size={humanSize[size]} className={className} />;
}
