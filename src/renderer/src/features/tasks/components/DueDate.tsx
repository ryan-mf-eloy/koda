import { CalendarClock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Task } from '@/domain';
import { Tooltip } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { dayIn, daysBetween, useZone } from '../lib/due-day';
import { closedStatuses } from '../lib/meta';

export interface DueDateProps {
  task: Pick<Task, 'dueAt' | 'status'>;
  className?: string;
}

/** Compact due date: "Today", "Tomorrow" or "Dec 12"; red once its day is over. */
export function DueDate({ task, className }: DueDateProps) {
  const { t, i18n } = useTranslation('tasks');
  const zone = useZone();
  const day = task.dueAt ? dayIn(zone, task.dueAt) : undefined;
  const today = dayIn(zone, new Date().toISOString());
  if (!day || !today) return null;
  const diff = daysBetween(today, day);
  const overdue = diff < 0 && !closedStatuses.has(task.status);
  // The day itself, whatever the zone of this computer is.
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(i18n.language, { ...options, timeZone: 'UTC' }).format(new Date(day));
  const text =
    diff === 0
      ? t('due.today')
      : diff === 1
        ? t('due.tomorrow')
        : diff === -1
          ? t('due.yesterday')
          : format({ month: 'short', day: 'numeric' });
  const full = format({ dateStyle: 'medium' });
  return (
    <Tooltip content={overdue ? t('due.overdueOn', { date: full }) : t('due.on', { date: full })}>
      <span
        className={cn(
          'inline-flex shrink-0 items-center gap-1 text-xs tabular',
          overdue ? 'font-medium text-danger' : 'text-fg-muted',
          className,
        )}
      >
        <CalendarClock strokeWidth={1.75} className="size-3.5" aria-hidden />
        {text}
      </span>
    </Tooltip>
  );
}
