import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Agent, Automation } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import { cn } from '@/shared/lib/cn';
import { formatRelative } from '@/shared/lib/format';
import { formatNextRun } from '../lib/stats';
import { AutomationMenu } from './AutomationMenu';
import { AutomationSwitch } from './AutomationSwitch';
import { RunSparkline } from './RunSparkline';
import { RunStatusGlyph } from './RunStatusGlyph';
import { useTriggerLabel } from './use-trigger-label';

export interface AutomationRowProps {
  automation: Automation;
  agent: Agent | undefined;
}

/**
 * 60px row inside the list card: the agent who runs it (its mood shows on the avatar), name and
 * trigger, last run, next run, recent history, switch and `⋯`.
 */
export function AutomationRow({ automation, agent }: AutomationRowProps) {
  const { t, i18n } = useTranslation('automations');
  const triggerLabel = useTriggerLabel();
  const last = automation.runs[0];
  const paused = !automation.enabled;

  const next = paused
    ? t('nextRun.paused')
    : automation.trigger.kind !== 'schedule'
      ? t('nextRun.onEvent')
      : automation.nextRunAt
        ? formatNextRun(automation.nextRunAt, t)
        : t('nextRun.none');

  return (
    <div
      className={cn(
        'group relative flex h-15 items-center gap-3 px-4 @lg:gap-4',
        'transition-colors duration-(--duration-fast) hover:bg-hover',
      )}
    >
      <div
        className={cn(
          'flex min-w-0 flex-1 items-center gap-3 transition-opacity duration-(--duration-base) @lg:gap-4',
          paused && 'opacity-55',
        )}
      >
        {agent ? (
          <AgentAvatar agent={agent} size="md" ringClassName="ring-surface" label={agent.name} />
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col">
          <Link
            to={`/automations/${automation.id}`}
            className="truncate text-sm font-medium text-fg outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:outline-ring"
          >
            {automation.name}
          </Link>
          <p className="truncate text-xs text-fg-muted">
            {[triggerLabel(automation), agent?.name].filter(Boolean).join(' · ')}
          </p>
        </div>
        <span className="hidden w-16 shrink-0 items-center gap-1.5 text-xs text-fg-muted tabular @lg:flex">
          {last ? (
            <>
              <RunStatusGlyph status={last.status} size={12} />
              {formatRelative(last.startedAt, new Date(), i18n.language)}
            </>
          ) : (
            t('run.never')
          )}
        </span>
        <span className="w-20 shrink-0 truncate text-xs text-fg-secondary tabular">
          <span className="sr-only">{t('row.nextRun')}: </span>
          {next}
        </span>
        <RunSparkline runs={automation.runs} className="hidden shrink-0 @xl:flex" />
      </div>
      <div className="relative z-10 flex shrink-0 items-center gap-1.5">
        <AutomationSwitch automation={automation} />
        <AutomationMenu automation={automation} />
      </div>
    </div>
  );
}
