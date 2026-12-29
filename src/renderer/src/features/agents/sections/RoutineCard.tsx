import { Ellipsis, Play } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ConfirmDialog, IconButton, Menu, MenuItem } from '@/design-system/primitives';
import {
  AuthorNote,
  AutomationSwitch,
  PausedNote,
  useAutomationCommands,
  useTriggerLabel,
} from '@/features/automations';
import type { CoreRoutine } from '@/services';
import { cn } from '@/shared/lib/cn';
import { TriggerIcon } from '../common/TriggerIcon';
import { formatFromNow } from '../lib/time';

export interface RoutineCardProps {
  routine: CoreRoutine;
  agentName: string;
  onEdit: () => void;
}

/** One routine: every control is a command of its own, not part of the agent's unsaved edits. */
export function RoutineCard({ routine, agentName, onEdit }: RoutineCardProps) {
  const { t, i18n } = useTranslation('agents');
  const triggerLabel = useTriggerLabel();
  const { runNow, test, duplicate, remove } = useAutomationCommands();
  const [starting, setStarting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { trigger, enabled, lastRunAt, nextRunAt } = routine;
  const hostOwed = routine.hostInstall?.controlOwed ?? false;

  return (
    <article
      aria-label={routine.name}
      className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4"
    >
      <header className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h3
            className={cn(
              'truncate text-sm font-medium',
              enabled ? 'text-fg' : 'text-fg-secondary',
            )}
          >
            {routine.name}
          </h3>
          <span className="inline-flex max-w-full items-center gap-1.5 self-start rounded-sm border border-line bg-inset px-1.5 py-0.5 text-xs text-fg-secondary">
            <TriggerIcon kind={trigger.kind} strokeWidth={1.75} className="size-3.5 shrink-0" />
            <span className="truncate">{triggerLabel(routine)}</span>
          </span>
        </div>
        <AutomationSwitch automation={routine} />
      </header>
      <PausedNote automation={routine} />
      {routine.author === 'agent' ? (
        <AuthorNote
          id={routine.id}
          name={routine.name}
          text={routine.instruction}
          trigger={trigger}
          agentName={agentName}
        />
      ) : null}
      <p className="line-clamp-2 text-sm text-fg-muted">{routine.instruction}</p>
      {hostOwed ? <p className="text-xs text-warning">{t('automations:pause_owed')}</p> : null}
      <footer className="flex items-center gap-3 text-xs text-fg-muted tabular">
        <span>
          {lastRunAt
            ? t('routines.lastRun', { when: formatFromNow(lastRunAt, i18n.language) })
            : t('routines.neverRan')}
        </span>
        {nextRunAt && enabled ? (
          <span>{t('routines.nextRun', { when: formatFromNow(nextRunAt, i18n.language) })}</span>
        ) : null}
        <span className="flex-1" />
        <Button
          size="sm"
          variant="ghost"
          icon={<Play strokeWidth={1.75} />}
          loading={starting}
          onClick={() => {
            setStarting(true);
            void runNow(routine).finally(() => setStarting(false));
          }}
        >
          {t('routines.runNow')}
        </Button>
        <Menu
          align="end"
          trigger={
            <IconButton size="sm" label={t('automations:row.menu', { name: routine.name })}>
              <Ellipsis strokeWidth={1.75} />
            </IconButton>
          }
        >
          <MenuItem onSelect={onEdit}>{t('common:actions.edit')}</MenuItem>
          <MenuItem onSelect={() => void test(routine)}>{t('automations:menu.test')}</MenuItem>
          <MenuItem onSelect={() => void duplicate(routine)}>
            {t('automations:menu.duplicate')}
          </MenuItem>
          <MenuItem tone="danger" onSelect={() => setConfirming(true)}>
            {t('common:actions.delete')}
          </MenuItem>
        </Menu>
      </footer>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('automations:confirmDelete.title', { name: routine.name })}
        description={t('automations:confirmDelete.description')}
        confirmLabel={t('routines.delete')}
        cancelLabel={t('common:actions.cancel')}
        onConfirm={() => remove(routine).then(() => undefined)}
      />
    </article>
  );
}
