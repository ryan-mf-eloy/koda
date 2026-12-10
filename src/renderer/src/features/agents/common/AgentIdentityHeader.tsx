import { useTranslation } from 'react-i18next';
import type { Agent } from '@/domain';
import { Badge } from '@/design-system/primitives';
import { Mascot, mascotPalette } from '@/design-system/mascots';
import { moodTone } from '../lib/moods';

export interface AgentIdentityHeaderProps {
  agent: Agent;
}

/** Big mascot on a soft hue halo, name, role and the live status line. */
export function AgentIdentityHeader({ agent }: AgentIdentityHeaderProps) {
  const { t } = useTranslation('agents');
  const palette = mascotPalette(agent.mascot.hue);
  return (
    <div className="flex items-center gap-3 px-1">
      <div
        className="flex size-20 shrink-0 items-center justify-center rounded-2xl"
        style={{
          background: `radial-gradient(circle at 50% 45%, ${palette.soft}, transparent 72%)`,
        }}
      >
        <Mascot spec={agent.mascot} mood={agent.mood} size="xl" label={agent.name} />
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 items-baseline gap-2">
          <h2 className="truncate text-lg font-medium">{agent.name}</h2>
          <span className="truncate text-xs text-fg-muted">{agent.role}</span>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <Badge tone={moodTone[agent.mood]} dot size="sm" className="shrink-0">
            {t(`common:mood.${agent.mood}`)}
          </Badge>
        </div>
        <p className="line-clamp-2 text-xs text-fg-secondary">
          {agent.activity ?? agent.description}
        </p>
      </div>
    </div>
  );
}
