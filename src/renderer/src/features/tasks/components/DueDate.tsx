import { CalendarClock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Task } from '@/domain';
import { Tooltip } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { isOverdue } from '../lib/meta';

export interface DueDateProps {
  task: Pick<Task, 'dueAt' | 'status'>;
  className?: string;
}

function dayDiff(iso: string, now: Date): number {
  const start = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((start(new Date(iso)).getTime() - start(now).getTime()) / 86_400_000);
}

/** Compact due date: "Today", "Tomorrow" or "Dec 12"; red when overdue. */
export function DueDate({ task, className }: DueDateProps) {
  const { t, i18n } = useTranslation('tasks');
  if (!task.dueAt) return null;
  const now = new Date();
  const diff = dayDiff(task.dueAt, now);
  const overdue = isOverdue(task, now);
  const text =
    diff === 0
      ? t('due.today')
      : diff === 1
        ? t('due.tomorrow')
        : diff === -1
          ? t('due.yesterday')
          : new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric' }).format(
              new Date(task.dueAt),
            );
  const full = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
    new Date(task.dueAt),
  );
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
