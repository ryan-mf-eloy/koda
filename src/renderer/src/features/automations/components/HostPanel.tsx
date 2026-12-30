import { useTranslation } from 'react-i18next';
import { Button, KeyValue, Timestamp } from '@/design-system/primitives';
import { useRemoteHost } from '@/features/hosts';
import { ON_THIS_COMPUTER, runCommand, type CoreAutomation } from '@/services';

export interface HostPanelProps {
  automation: Pick<CoreAutomation, 'id' | 'hostId' | 'hostInstall'> | undefined;
  /** The host that the form has now. */
  hostId: string;
}

/**
 * Where the automation runs while this computer is off (L18 §5.13.6). The host that the Core
 * reports is shown with what it was told and what it said back; without one there is only the note.
 */
export function HostPanel({ automation, hostId }: HostPanelProps) {
  const { t, i18n } = useTranslation('automations');
  const remote = useRemoteHost(hostId);
  const install = automation?.hostInstall;
  if (!automation || !install)
    return (
      <p className="text-xs text-fg-muted">
        {remote ? t('host_needs_desktop_there', { host: remote.name }) : t('host_needs_desktop')}
      </p>
    );

  const { desired, desiredReason, observed, controlOwed, leaseEndsAt, lastHostRunAt } = install;
  const known = desiredReason ? `paused.${desiredReason}.short` : '';
  const takeOver = () =>
    runCommand('automations.uninstallFromHost', { id: automation.id }).catch(() => undefined);

  return (
    <section className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-3">
      <h3 className="text-sm font-medium">{t('host.title')}</h3>
      <KeyValue
        items={[
          { label: t('host.state'), value: t(`host.states.${install.state}`) },
          {
            label: t('host.desired'),
            value: `${t(`host.wanted.${desired}`)}${
              known ? ` · ${t(known, { defaultValue: desiredReason })}` : ''
            }`,
          },
          {
            label: t('host.observed'),
            value: observed
              ? t(`paused.${observed.pausedReason}.short`, { defaultValue: observed.pausedReason })
              : t('host.same'),
          },
          {
            label: t('host.lastRun'),
            value: lastHostRunAt ? <Timestamp date={lastHostRunAt} /> : t('run.never'),
          },
          {
            label: t('host.lease'),
            value: leaseEndsAt
              ? new Intl.DateTimeFormat(i18n.language, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }).format(new Date(leaseEndsAt))
              : t('host.noLease'),
          },
        ]}
      />
      {controlOwed ? (
        <p role="status" className="text-xs text-warning">
          {t(
            desired === 'removed'
              ? 'removal_owed'
              : desired === 'paused'
                ? 'pause_owed'
                : 'start_fresh_owed',
          )}
        </p>
      ) : null}
      <p className="text-xs text-fg-muted">{t('host_offline_tools')}</p>
      {ON_THIS_COMPUTER ? (
        <Button size="sm" className="self-start" onClick={() => void takeOver()}>
          {t('host.takeOver')}
        </Button>
      ) : null}
    </section>
  );
}
