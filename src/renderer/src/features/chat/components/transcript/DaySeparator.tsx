import { useTranslation } from 'react-i18next';
import type { DaySeparatorItem } from '../model';
import { formatTime } from '@/shared/lib/format';

export interface DaySeparatorProps {
  item: DaySeparatorItem;
}

/** Centred "Today" / "Yesterday 11:12 PM" / "Mon, Dec 7" between days. */
export function DaySeparator({ item }: DaySeparatorProps) {
  const { t, i18n } = useTranslation('chat');
  const locale = i18n.language;
  const label =
    item.day === 'today'
      ? t('common:time.today')
      : item.day === 'yesterday'
        ? `${t('common:time.yesterday')} ${formatTime(item.at, locale)}`
        : new Intl.DateTimeFormat(locale, {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
          }).format(new Date(item.at));
  return (
    <div role="separator" aria-label={label} className="flex items-center gap-3 py-1">
      <span className="h-px flex-1 bg-line" />
      <span className="text-xs text-fg-muted">{label}</span>
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}
