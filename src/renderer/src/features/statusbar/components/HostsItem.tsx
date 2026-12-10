import { Server } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Host } from '@/domain';
import { StatusDot } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { PopoverSection } from './PopoverSection';
import { StatusItem } from './StatusItem';

export interface HostsItemProps {
  hosts: Host[];
  online: number;
  total: number;
  measure?: boolean;
}

const tone = { online: 'success', offline: 'neutral', connecting: 'warning' } as const;

/** `2 hosts`; the popover shows each host with an online/offline dot. */
export function HostsItem({ hosts, online, total, measure }: HostsItemProps) {
  const { t } = useTranslation('statusbar');

  return (
    <StatusItem
      measure={measure}
      align="end"
      description={t('hosts.label', { online, total })}
      popover={
        <PopoverSection
          title={t('hosts.title')}
          meta={
            <span className="text-xs text-fg-muted tabular">
              {online}/{total}
            </span>
          }
          className="flex flex-col gap-1"
        >
          {hosts.map((host) => (
            <div key={host.id} className="flex items-center gap-2 py-1 text-xs">
              <StatusDot
                tone={tone[host.status]}
                pulse={host.status === 'connecting'}
                label={t(`hosts.status.${host.status}`)}
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span
                  className={cn(
                    'truncate',
                    host.status === 'offline' ? 'text-fg-muted' : 'text-fg',
                  )}
                >
                  {host.name}
                </span>
                {host.address ? (
                  <span className="truncate font-mono text-2xs text-fg-muted">{host.address}</span>
                ) : null}
              </span>
              <span className="text-2xs text-fg-muted">{t(`hosts.kind.${host.kind}`)}</span>
            </div>
          ))}
        </PopoverSection>
      }
    >
      <Server strokeWidth={1.75} />
      <span className="tabular">{t('hosts.short', { count: online })}</span>
    </StatusItem>
  );
}
