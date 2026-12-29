import { useTranslation } from 'react-i18next';
import { StatusDot } from '@/design-system/primitives';
import { useQuery, type StatusSnapshotEntity } from '@/services';
import { cn } from '@/shared/lib/cn';
import { formatRelative } from '@/shared/lib/format';
import { ListState } from './ListState';
import { PopoverSection } from './PopoverSection';

type OwnHost = StatusSnapshotEntity['autonomousHosts'][number];

export interface HostsPopoverProps {
  online: number;
  total: number;
  /** Hosts that go on with automations while this computer is away (L22 §5.8). */
  autonomous: OwnHost[];
  now: number;
}

const tone = { online: 'success', offline: 'neutral', connecting: 'warning' } as const;

/** Each host with its state, and what a host does on its own. */
export function HostsPopover({ online, total, autonomous, now }: HostsPopoverProps) {
  const { t, i18n } = useTranslation('statusbar');
  const query = useQuery('code.listHosts', {});
  const away = new Map<string, OwnHost>(autonomous.map((host) => [host.hostId, host]));
  const own = (host: OwnHost | undefined) => {
    if (!host) return null;
    const at = host.state === 'likely-stopped-offline-limit' ? host.leaseEndsAt : host.lastSyncAt;
    return t(`hosts.own.${host.state}`, {
      count: host.installed,
      time: at ? formatRelative(at, new Date(now), i18n.language) : t('sync.never'),
    });
  };

  return (
    <PopoverSection
      title={t('hosts.title')}
      meta={
        <span className="text-xs text-fg-muted tabular">
          {online}/{total}
        </span>
      }
      className="flex flex-col gap-1"
    >
      <ListState query={query} empty={undefined} />
      {(query.data ?? []).map((host) => (
        <div key={host.id} className="flex items-center gap-2 py-1 text-xs">
          <StatusDot
            tone={tone[host.status]}
            pulse={host.status === 'connecting'}
            label={t(`hosts.status.${host.status}`)}
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span
              className={cn('truncate', host.status === 'offline' ? 'text-fg-muted' : 'text-fg')}
            >
              {host.name}
            </span>
            {host.address ? (
              <span className="truncate font-mono text-2xs text-fg-muted">{host.address}</span>
            ) : null}
            {away.has(host.id) ? (
              <span className="text-2xs text-fg-secondary">{own(away.get(host.id))}</span>
            ) : null}
          </span>
          <span className="text-2xs text-fg-muted">{t(`hosts.kind.${host.kind}`)}</span>
        </div>
      ))}
    </PopoverSection>
  );
}
