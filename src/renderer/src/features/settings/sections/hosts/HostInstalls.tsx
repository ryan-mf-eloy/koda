import { useTranslation } from 'react-i18next';
import { Timestamp } from '@/design-system/primitives';
import { usePagedQuery, type HostAutonomyInstall } from '@/services';

/** What one install is doing, in the order of what a person has to know first (L24b §4.8). */
export function installText(one: HostAutonomyInstall) {
  if (one.uninstallOwed || one.state === 'uninstall_owed') return 'removing';
  if (one.state === 'desktop') return 'here';
  if (one.state === 'installing' || one.revInstalled === null) return 'waiting';
  if (one.desired === 'paused' && one.observed?.state !== 'paused') return 'pausing';
  if (one.observed?.state === 'paused') return 'paused';
  return one.revInstalled < one.revWanted ? 'older' : 'installed';
}

/** The automations that run on a host without this computer. */
export function HostInstalls({
  name,
  installs,
}: {
  name: string;
  installs: readonly HostAutonomyInstall[];
}) {
  const { t } = useTranslation('hosts');
  const automations = usePagedQuery('automations.list', {}).items;
  if (installs.length === 0)
    return <p className="text-xs text-fg-muted">{t('autonomy.noInstalls', { name })}</p>;
  return (
    <ul aria-label={t('autonomy.installs')} className="flex w-full flex-col gap-1">
      {installs.map((one) => (
        <li key={one.installId} className="flex flex-wrap gap-x-2 text-xs">
          <span className="text-fg">
            {automations.find(({ id }) => id === one.automationId)?.name ??
              t('autonomy.unknownAutomation')}
          </span>
          <span className="text-fg-muted">
            {t(`autonomy.install.${installText(one)}`, { name })}
            {one.leaseUntil ? (
              <>
                {' '}
                · {t('autonomy.leaseUntil')} <Timestamp date={one.leaseUntil} />
              </>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
