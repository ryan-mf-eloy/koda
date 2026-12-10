import { Bell } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { Agent, InboxItem } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import { Button, PopoverClose } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { formatRelative } from '@/shared/lib/format';
import { PopoverSection } from './PopoverSection';
import { StatusItem } from './StatusItem';
import { clockNow } from '@/shared/live';

export interface NotificationsItemProps {
  items: InboxItem[];
  agents: Agent[];
  measure?: boolean;
}

/** Bell with a dot when something is unread; the popover shows the latest five inbox items. */
export function NotificationsItem({ items, agents, measure }: NotificationsItemProps) {
  const { t, i18n } = useTranslation('statusbar');
  const navigate = useNavigate();
  const latest = [...items].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 5);
  const unread = items.filter((item) => !item.read).length;

  return (
    <StatusItem
      measure={measure}
      align="end"
      iconLabel={unread ? t('notifications.unread', { count: unread }) : t('notifications.label')}
      popover={
        <PopoverSection
          title={t('notifications.title')}
          className="flex flex-col gap-0.5 px-1.5 pb-1.5"
          footer={
            <PopoverClose asChild>
              <Button size="sm" variant="ghost" onClick={() => navigate('/inbox')}>
                {t('notifications.all')}
              </Button>
            </PopoverClose>
          }
        >
          {latest.length === 0 ? (
            <p className="px-1.5 pb-1 text-xs text-fg-muted">{t('notifications.empty')}</p>
          ) : null}
          {latest.map((item) => {
            const agent = agents.find((a) => a.id === item.agentId);
            return (
              <PopoverClose asChild key={item.id}>
                <button
                  type="button"
                  onClick={() => navigate(item.href)}
                  className="flex items-start gap-2.5 rounded-md px-1.5 py-1.5 text-left outline-none hover:bg-hover focus-visible:bg-hover"
                >
                  {agent ? (
                    <AgentAvatar agent={agent} size="sm" showStatus={false} label={null} />
                  ) : (
                    <Bell strokeWidth={1.75} className="mt-0.5 size-4 shrink-0 text-fg-muted" />
                  )}
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span
                      className={cn(
                        'truncate text-sm',
                        item.read ? 'text-fg-secondary' : 'font-medium text-fg',
                      )}
                    >
                      {item.title}
                    </span>
                    <span className="truncate text-xs text-fg-muted">{item.body}</span>
                  </span>
                  <span className="shrink-0 text-2xs text-fg-muted tabular">
                    {formatRelative(item.at, new Date(clockNow()), i18n.language)}
                  </span>
                </button>
              </PopoverClose>
            );
          })}
        </PopoverSection>
      }
    >
      <span className="relative flex">
        <Bell strokeWidth={1.75} />
        {unread > 0 ? (
          <span className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-danger ring-2 ring-frame" />
        ) : null}
      </span>
    </StatusItem>
  );
}
