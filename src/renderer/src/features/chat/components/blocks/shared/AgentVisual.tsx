import { AgentAvatar } from '@/design-system/mascots';
import { services, useResource } from '@/services';
import { cn } from '@/shared/lib/cn';
import { visualTile } from './visual-tile';

const mascotSize = { 32: 'md', 40: 'md', 48: 'lg' } as const;

/** An agent's mascot as a card or row visual; a quiet placeholder while it loads. */
export function AgentVisual({ agentId, size }: { agentId: string; size: 32 | 40 | 48 }) {
  const agent = useResource(() => services.agents.get(agentId), [agentId]);
  if (agent.status !== 'ready' || !agent.data) {
    return <span aria-hidden className={cn('shrink-0 rounded-full bg-inset', visualTile[size])} />;
  }
  return (
    <AgentAvatar
      agent={agent.data}
      size={mascotSize[size]}
      showStatus={false}
      animated={false}
      label={null}
    />
  );
}
