import { AlarmClock, ArrowUpRight, Mail, MailOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IconButton, Tooltip } from '@/design-system/primitives';
import type { InboxItem } from '@/domain';
import { cn } from '@/shared/lib/cn';

export interface RowActionsProps {
  item: InboxItem;
  onToggleRead: () => void;
  onSnooze: () => void;
  onOpen: () => void;
  className?: string;
}

/** Mark read / snooze / open. Shown on row hover and in the preview toolbar. */
export function RowActions({ item, onToggleRead, onSnooze, onOpen, className }: RowActionsProps) {
  const { t } = useTranslation('inbox');
  const readLabel = item.read ? t('actions.markUnread') : t('actions.markRead');
  return (
    <div className={cn('flex items-center gap-0.5', className)}>
      <Tooltip content={readLabel} kbd={['E']}>
        <IconButton label={readLabel} size="sm" onClick={onToggleRead}>
          {item.read ? <Mail strokeWidth={1.75} /> : <MailOpen strokeWidth={1.75} />}
        </IconButton>
      </Tooltip>
      <Tooltip content={t('actions.snooze')}>
        <IconButton label={t('actions.snooze')} size="sm" onClick={onSnooze}>
          <AlarmClock strokeWidth={1.75} />
        </IconButton>
      </Tooltip>
      <Tooltip content={t('common:actions.open')} kbd={['enter']}>
        <IconButton label={t('common:actions.open')} size="sm" onClick={onOpen}>
          <ArrowUpRight strokeWidth={1.75} />
        </IconButton>
      </Tooltip>
    </div>
  );
}
