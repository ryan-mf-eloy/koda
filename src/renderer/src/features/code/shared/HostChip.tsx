import { useTranslation } from 'react-i18next';
import type { GitHost, Host } from '@/domain';
import { BrandIcon } from '@/design-system/brands';
import { StatusDot, Tooltip } from '@/design-system/primitives';

export interface HostChipProps {
  host: GitHost;
  machine?: Host;
}

/** Where the repo lives (GitHub / GitLab) and which machine its worktrees run on. */
export function HostChip({ host, machine }: HostChipProps) {
  const { t } = useTranslation('code');
  return (
    <Tooltip
      content={machine ? t('header.runsOn', { name: machine.name }) : t(`header.host.${host}`)}
    >
      <span className="inline-flex h-control-md items-center gap-1.5 rounded-md border border-line px-2 text-xs text-fg-secondary">
        {host === 'local' ? null : <BrandIcon brand={host} size={14} label={null} />}
        <span>{t(`header.host.${host}`)}</span>
        {machine ? (
          <>
            <span aria-hidden className="text-fg-faint">
              ·
            </span>
            <StatusDot
              tone={
                machine.status === 'online'
                  ? 'success'
                  : machine.status === 'connecting'
                    ? 'warning'
                    : 'neutral'
              }
              size={6}
            />
            <span className="text-fg-muted">{machine.name}</span>
          </>
        ) : null}
      </span>
    </Tooltip>
  );
}
