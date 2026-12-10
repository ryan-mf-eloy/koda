import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/lib/cn';
import { formatRelative } from '@/shared/lib/format';
import { useNow } from '@/shared/live';

export interface TimestampProps {
  /** ISO string or Date. */
  date: string | Date;
  /** Fixed "now" (tests); otherwise the label refreshes every minute (frozen under `?live=off`). */
  now?: Date;
  className?: string;
}

/** Compact relative time ("6m", "3h") with the absolute time as a tooltip. */
export function Timestamp({ date, now, className }: TimestampProps) {
  const { i18n } = useTranslation();
  const locale = i18n.language || 'en';
  const clock = useNow(60_000);
  const iso = typeof date === 'string' ? date : date.toISOString();
  const absolute = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));

  return (
    <time
      dateTime={iso}
      title={absolute}
      className={cn('whitespace-nowrap text-fg-muted tabular', className)}
    >
      {formatRelative(iso, now ?? new Date(clock), locale)}
    </time>
  );
}
