import { CalendarClock, Ellipsis, Play, Webhook, Zap, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Routine } from '@/domain';
import { Button, IconButton, Menu, MenuItem, Switch, toast } from '@/design-system/primitives';
import { useTriggerLabel } from '@/features/automations';
import { cn } from '@/shared/lib/cn';
import { useDescribeCron } from '../common/use-describe-cron';
import { formatFromNow } from '../lib/time';

const triggerIcon: Record<Routine['trigger']['kind'], LucideIcon> = {
  schedule: CalendarClock,
  event: Zap,
  webhook: Webhook,
};

export interface RoutineCardProps {
  routine: Routine;
  onChange: (routine: Routine) => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function RoutineCard({ routine, onChange, onEdit, onDelete }: RoutineCardProps) {
  const { t, i18n } = useTranslation('agents');
  const describe = useDescribeCron();
  const triggerLabel = useTriggerLabel();
  const [running, setRunning] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const Icon = triggerIcon[routine.trigger.kind];
  const label =
    routine.trigger.kind === 'schedule' ? describe(routine.trigger.cron) : triggerLabel(routine);

  const runNow = () => {
    setRunning(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setRunning(false);
      onChange({ ...routine, lastRunAt: new Date().toISOString() });
      toast({ tone: 'success', title: t('routines.ranToast', { name: routine.name }) });
    }, 1200);
  };

  return (
    <article
      className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4"
      data-enabled={routine.enabled}
    >
      <header className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h3
            className={cn(
              'truncate text-sm font-medium',
              routine.enabled ? 'text-fg' : 'text-fg-secondary',
            )}
          >
            {routine.name}
          </h3>
          <span className="inline-flex max-w-full items-center gap-1.5 self-start rounded-sm border border-line bg-inset px-1.5 py-0.5 text-xs text-fg-secondary">
            <Icon strokeWidth={1.75} className="size-3.5 shrink-0" />
            <span className="truncate">{label}</span>
            {routine.trigger.kind === 'schedule' ? (
              <span className="font-mono text-2xs text-fg-muted">{routine.trigger.cron}</span>
            ) : null}
          </span>
        </div>
        <Switch
          checked={routine.enabled}
          onCheckedChange={(enabled) => onChange({ ...routine, enabled })}
          aria-label={t('routines.enable', { name: routine.name })}
        />
      </header>
      <p className="line-clamp-2 text-sm text-fg-muted">{routine.instruction}</p>
      <footer className="flex items-center gap-3 text-xs text-fg-muted tabular">
        <span>
          {routine.lastRunAt
            ? t('routines.lastRun', { when: formatFromNow(routine.lastRunAt, i18n.language) })
            : t('routines.neverRan')}
        </span>
        {routine.nextRunAt && routine.enabled ? (
          <span>
            {t('routines.nextRun', { when: formatFromNow(routine.nextRunAt, i18n.language) })}
          </span>
        ) : null}
        <span className="flex-1" />
        <Button
          size="sm"
          variant="ghost"
          icon={<Play strokeWidth={1.75} />}
          loading={running}
          onClick={runNow}
        >
          {t('routines.runNow')}
        </Button>
        <Menu
          align="end"
          trigger={
            <IconButton size="sm" label={t('common:actions.more')}>
              <Ellipsis strokeWidth={1.75} />
            </IconButton>
          }
        >
          <MenuItem onSelect={onEdit}>{t('common:actions.edit')}</MenuItem>
          <MenuItem tone="danger" onSelect={onDelete}>
            {t('common:actions.delete')}
          </MenuItem>
        </Menu>
      </footer>
    </article>
  );
}
