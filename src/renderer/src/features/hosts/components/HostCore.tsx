import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button, ConfirmDialog, Progress } from '@/design-system/primitives';
import { useQuery, useStream, type HostDetailView, type HostJobProgress } from '@/services';
import { translateMessage } from '@/shared/i18n/translate-message';
import { useHostCore } from '../hooks/use-host-core';
import { coreNeeds } from '../lib/host-core';

/** The Koda that works on the host itself: which version, and what it waits for (L24b §4.3, §9). */
export function HostCore({ host }: { host: HostDetailView }) {
  const { t } = useTranslation('hosts');
  const own = useQuery('system.info', {}).data?.coreVersion;
  const core = useHostCore(host);
  const [asking, setAsking] = useState(false);
  const needs = coreNeeds(host, own);
  if (!needs) return null;
  const online = host.linkState === 'online';
  const button = (label: string, work: () => void, quiet = false): ReactNode => (
    <Button
      size="sm"
      variant={quiet ? 'ghost' : 'secondary'}
      disabled={!online}
      loading={core.pending}
      onClick={work}
    >
      {label}
    </Button>
  );
  return (
    <section aria-label={t('core.title')} className="flex flex-col items-start gap-2">
      <h4 className="text-xs font-medium text-fg">{t('core.title')}</h4>
      <p className="text-xs text-fg-secondary">
        {t(`core.${needs.text}`, { version: host.coreVersion, own })}
      </p>
      {core.jobId ? <Job jobId={core.jobId} said={core.said} hear={core.hear} /> : null}
      {core.refused ? (
        <p role="alert" className="text-xs text-danger">
          {translateMessage(core.refused.messageRef)}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {needs.step === 'install' && !core.working
          ? button(t('core.install'), () => void core.install())
          : null}
        {needs.step === 'again' && !core.working
          ? button(t('core.again'), () => void core.install())
          : null}
        {needs.step === 'update' && !core.working
          ? button(t('core.update'), () => void core.update())
          : null}
        {needs.step === 'stop' ? button(t('core.stopAndUpdate'), () => setAsking(true)) : null}
        {needs.step === 'repair' && !core.working
          ? button(t('core.repair'), () => void core.install(), true)
          : null}
        {needs.step === 'here' ? (
          <Link to="/settings/about" className="text-xs underline underline-offset-2">
            {t('core.updateHere')}
          </Link>
        ) : null}
      </div>
      {host.capabilities?.forwards.streamLocal === false ? (
        <p className="text-xs text-fg-muted">{t('core.sharedPort')}</p>
      ) : null}
      {!online && needs.step && needs.step !== 'here' ? (
        <p className="text-xs text-fg-muted">{t('core.connectFirst')}</p>
      ) : null}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t('core.stopTitle', { name: host.name })}
        description={t('core.stopText')}
        confirmLabel={t('core.stopConfirm')}
        cancelLabel={t('common:actions.cancel')}
        onConfirm={core.stopAndUpdate}
      />
    </section>
  );
}

interface JobProps {
  jobId: string;
  said: HostJobProgress | undefined;
  hear: (said: HostJobProgress) => void;
}

/** What the job is at. When it failed, the step and the reason stay. */
function Job({ jobId, said, hear }: JobProps) {
  const { t, i18n } = useTranslation('hosts');
  useStream('hosts.job', { jobId: jobId as `job_${string}` }, (frame) => {
    const last = frame.type === 'items' ? frame.items.at(-1) : undefined;
    if (last) hear(last as HostJobProgress);
  });
  if (!said) return null;
  const known = i18n.exists(`core.steps.${said.step}`, { ns: 'hosts' });
  const step = known ? t(`core.steps.${said.step}`) : said.step;
  if (said.error)
    return (
      <p role="alert" className="text-xs text-danger">
        {t('core.failedAt', { step })} {translateMessage({ ...said.error, key: said.error.code })}
      </p>
    );
  if (said.done)
    return (
      <p role="status" className="text-xs text-fg-secondary">
        {t('core.done')}
      </p>
    );
  return (
    <div className="flex w-full max-w-80 flex-col gap-1">
      <p role="status" className="text-xs text-fg-secondary">
        {step}
      </p>
      {said.pct === null ? null : <Progress aria-label={step} value={said.pct / 100} />}
    </div>
  );
}
