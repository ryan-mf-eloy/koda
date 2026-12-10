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
import { TriggerIcon } from './TriggerIcon';
import { useTriggerLabel } from './use-trigger-label';

export interface AutomationRowProps {
  automation: Automation;
  agent: Agent | undefined;
}

/** 64px card: trigger, name, chip, agent, last/next run, history, switch, `⋯`. */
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
        'group relative flex h-16 items-center gap-3 rounded-lg border border-line bg-surface px-4 @lg:gap-4',
        'transition-[border-color,background-color] duration-(--duration-fast) hover:border-line-strong',
      )}
    >
      <div
        className={cn(
          'flex min-w-0 flex-1 items-center gap-3 transition-opacity duration-(--duration-base) @lg:gap-4',
          paused && 'opacity-55',
        )}
      >
        <TriggerIcon kind={automation.trigger.kind} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Link
            to={`/automations/${automation.id}`}
            className="truncate text-sm font-medium text-fg outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-ring"
          >
            {automation.name}
          </Link>
          <p className="truncate text-xs text-fg-muted">{automation.description}</p>
        </div>
        <span className="hidden w-40 shrink-0 @2xl:block">
          <span className="inline-flex max-w-full items-center rounded-sm bg-hover px-1.5 py-0.5 text-xs text-fg-secondary">
            <span className="truncate">{triggerLabel(automation)}</span>
          </span>
        </span>
        <span className="hidden w-24 shrink-0 items-center gap-1.5 text-xs text-fg-secondary @4xl:flex">
          {agent ? <AgentAvatar agent={agent} size="xs" /> : null}
          <span className="truncate">{agent?.name}</span>
        </span>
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
