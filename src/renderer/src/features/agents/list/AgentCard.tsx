import { MessageSquare } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Agent, AgentMood } from '@/domain';
import { Badge, Tooltip } from '@/design-system/primitives';
import { Mascot, mascotPalette } from '@/design-system/mascots';
import { cn } from '@/shared/lib/cn';
import { moodTone } from '../lib/moods';
import { AgentModelIcon } from '../common/AgentModelIcon';

export interface AgentCardProps {
  agent: Agent;
  modelName?: string;
  paused?: boolean;
}

/** Calm moods wake up and look at the pointer while the card is hovered. */
const wakeOnHover: AgentMood[] = ['idle', 'sleeping', 'success'];

/** Gallery card: big mascot, then name + role, one sentence, and one line of meta. */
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
      className="group relative h-full rounded-xl border border-line bg-surface transition-colors duration-(--duration-fast) ease-out hover:border-line-strong"
    >
      <Link
        to={`/agents/${agent.id}`}
        className="flex h-full gap-4 rounded-xl p-4 outline-none focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span
          className="flex size-24 shrink-0 items-center justify-center rounded-2xl"
          style={{
            background: `radial-gradient(circle at 50% 50%, ${palette.soft}, transparent 72%)`,
          }}
        >
          <Mascot spec={agent.mascot} mood={mood} size={88} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1 py-0.5 pr-6">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="truncate text-base font-medium text-fg">{agent.name}</span>
            <span className="truncate text-sm text-fg-muted">{agent.role}</span>
          </span>
          <span className="line-clamp-2 text-sm text-fg-secondary">{agent.description}</span>
          <span className="mt-auto flex min-w-0 items-center gap-1.5 pt-1 text-xs text-fg-muted">
            <AgentModelIcon modelId={agent.modelId} providerId={agent.providerId} />
            <span className="min-w-0 truncate">{modelName ?? agent.modelId}</span>
            <span aria-hidden>·</span>
            {paused ? (
              <span className="shrink-0">{t('list.paused')}</span>
            ) : (
              <Badge size="sm" dot tone={moodTone[agent.mood]} className="shrink-0">
                {t(`common:mood.${agent.mood}`)}
              </Badge>
            )}
            {agent.workingCount > 0 && !paused ? (
              <>
                <span aria-hidden>·</span>
                <span className="shrink-0 tabular">
                  {t('list.working', { count: agent.workingCount })}
                </span>
              </>
            ) : null}
          </span>
        </span>
      </Link>
      <Tooltip content={t('list.chatWith', { name: agent.name })}>
        <Link
          to={`/chat/dm-${agent.id}`}
          aria-label={t('list.chatWith', { name: agent.name })}
          className={cn(
            'absolute top-3 right-3 inline-flex size-control-sm items-center justify-center rounded-md text-fg-muted outline-none',
            'opacity-0 transition-opacity duration-(--duration-fast) group-hover:opacity-100 hover:bg-hover hover:text-fg focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring',
          )}
        >
          <MessageSquare strokeWidth={1.75} className="size-4" />
        </Link>
      </Tooltip>
    </article>
  );
}
