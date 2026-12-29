import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Agent } from '@/domain';
import { Button } from '@/design-system/primitives';
import { AgentAvatar } from '@/design-system/mascots';
import { useAgentLive, useAgentWorkingCount } from '@/shared/agents';
import { coreEntityId, useQuery } from '@/services';
import { cn } from '@/shared/lib/cn';
import type { EditorSection } from '../lib/sections';

export interface CurrentActivityProps {
  agent: Agent;
  onSelectSection: (section: EditorSection) => void;
}

/** What the agent is doing right now, tinted amber when it needs you and red when it failed. */
export function CurrentActivity({ agent, onSelectSection }: CurrentActivityProps) {
  const { t } = useTranslation('agents');
  const { mood, activity } = useAgentLive(agent);
  const routines = useQuery('routines.list', { agentId: coreEntityId('agt', agent.id) }).data;
  const working = useAgentWorkingCount(agent);
  const tone =
    mood === 'waiting'
      ? 'border-warning-line bg-warning-soft'
      : mood === 'error'
        ? 'border-danger-line bg-danger-soft'
        : 'border-line bg-surface';

  return (
    <div className={cn('flex items-center gap-3 rounded-lg border px-4 py-3', tone)}>
      <AgentAvatar agent={agent} size="md" label={null} ringClassName="ring-surface" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-2xs font-medium text-fg-muted">{t('overview.now')}</span>
        <span className="truncate text-sm">
          {activity ?? t('overview.idleNow', { name: agent.name })}
        </span>
      </div>
      {working > 0 ? (
        <span className="shrink-0 text-xs text-fg-muted tabular">
          {t('list.working', { count: working })}
        </span>
      ) : null}
      {mood === 'waiting' || mood === 'error' ? (
        <Button asChild size="sm" variant="secondary" iconRight={<ArrowRight strokeWidth={1.75} />}>
          <Link to={`/chat/dm-${agent.id}`}>{t('overview.open')}</Link>
        </Button>
      ) : (
        <Button size="sm" variant="ghost" onClick={() => onSelectSection('routines')}>
          {routines
            ? t('overview.routines', {
                count: routines.filter((routine) => routine.enabled).length,
              })
            : t('sections.routines')}
        </Button>
      )}
    </div>
  );
}
