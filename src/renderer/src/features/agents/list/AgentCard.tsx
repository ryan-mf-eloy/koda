import { MessageSquare, Settings2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Agent, AgentMood } from '@/domain';
import { Badge, Button, RingProgress, Tooltip } from '@/design-system/primitives';
import { Mascot, mascotPalette } from '@/design-system/mascots';
import { cn } from '@/shared/lib/cn';
import { formatPercent } from '@/shared/lib/format';
import { moodTone } from '../lib/moods';

export interface AgentCardProps {
  agent: Agent;
  modelName?: string;
  paused?: boolean;
}

/** Calm moods wake up and look at the pointer while the card is hovered. */
const wakeOnHover: AgentMood[] = ['idle', 'sleeping', 'success'];

export function AgentCard({ agent, modelName, paused = false }: AgentCardProps) {
  const { t } = useTranslation('agents');
  const [hovered, setHovered] = useState(false);
  const mood: AgentMood = paused
    ? 'sleeping'
    : hovered && wakeOnHover.includes(agent.mood)
      ? 'idle'
      : agent.mood;
  const palette = mascotPalette(agent.mascot.hue);

  return (
    <article
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      className={cn(
        'group flex flex-col rounded-xl border border-line bg-surface',
        'transition-[border-color,transform] duration-(--duration-fast) ease-out hover:border-line-strong',
      )}
    >
      <Link
        to={`/agents/${agent.id}`}
        className="flex flex-1 flex-col gap-3 rounded-t-xl p-4 outline-none focus-visible:outline-2 focus-visible:outline-ring"
      >
        <div className="flex items-start gap-3">
          <div
            className="flex size-[72px] shrink-0 items-center justify-center rounded-2xl"
            style={{
              background: `radial-gradient(circle at 50% 45%, ${palette.soft}, transparent 72%)`,
            }}
          >
            <Mascot spec={agent.mascot} mood={mood} size="xl" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1 pt-1">
            <div className="flex min-w-0 items-center gap-2">
              <h3 className="truncate text-base font-medium">{agent.name}</h3>
              <span className="truncate rounded-sm bg-hover px-1.5 py-px text-2xs font-medium text-fg-secondary">
                {agent.role}
              </span>
            </div>
            <p className="line-clamp-2 text-sm text-fg-muted">{agent.description}</p>
          </div>
        </div>
        <div className="mt-auto flex min-w-0 items-center gap-2 text-xs text-fg-muted">
          <span className="min-w-0 truncate font-mono text-2xs" title={modelName}>
            {modelName ?? agent.modelId}
          </span>
          <span aria-hidden className="text-fg-faint">
            ·
          </span>
          {paused ? (
            <Badge size="sm">{t('list.paused')}</Badge>
          ) : (
            <Badge size="sm" dot tone={moodTone[agent.mood]} className="shrink-0">
              {t(`common:mood.${agent.mood}`)}
            </Badge>
          )}
          <span className="flex-1" />
          <Tooltip content={t('list.context', { value: formatPercent(agent.contextUsage) })}>
            <span className="flex shrink-0 items-center gap-1.5 tabular">
              <RingProgress
                value={agent.contextUsage}
                size={14}
                aria-label={t('list.contextLabel')}
              />
              {formatPercent(agent.contextUsage)}
            </span>
          </Tooltip>
        </div>
      </Link>
      <footer className="flex items-center gap-1 border-t border-line px-2 py-1.5">
        <Button asChild size="sm" variant="ghost" icon={<MessageSquare strokeWidth={1.75} />}>
          <Link to={`/chat/dm-${agent.id}`}>{t('actions.chat')}</Link>
        </Button>
        <Button asChild size="sm" variant="ghost" icon={<Settings2 strokeWidth={1.75} />}>
          <Link to={`/agents/${agent.id}?section=identity`}>{t('actions.configure')}</Link>
        </Button>
        {agent.workingCount > 0 ? (
          <span className="ml-auto min-w-0 truncate pr-2 text-xs text-fg-muted tabular">
            {t('list.working', { count: agent.workingCount })}
          </span>
        ) : null}
      </footer>
    </article>
  );
}
