import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/lib/cn';
import { formatRelative } from '@/shared/lib/format';

export interface TimestampProps {
  /** ISO string or Date. */
  date: string | Date;
  /** Fixed "now" (tests, screenshots); otherwise the label refreshes every minute. */
  now?: Date;
  className?: string;
}

function useMinuteClock(enabled: boolean): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, [enabled]);
  return now;
}

/** Compact relative time ("6m", "3h") with the absolute time as a tooltip. */
export function Timestamp({ date, now, className }: TimestampProps) {
  const { i18n } = useTranslation();
  const locale = i18n.language || 'en';
  const clock = useMinuteClock(now === undefined);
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
      {formatRelative(iso, now ?? clock, locale)}
    </time>
  );
}
