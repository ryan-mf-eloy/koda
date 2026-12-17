import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ConfirmDialog, Switch } from '@/design-system/primitives';
import { pickGrants, runCommand, useDataLayer } from '@/services';
import { AcpReview } from './AcpReview';
import { active, family, protocol, targetOf, usable, type Installation } from './installations';
import { LoginForm } from './LoginForm';
import { LoginRow } from './LoginRow';
import { RuntimeDisclosure } from './RuntimeDisclosure';
import { useRuntimeAction } from './use-runtime-action';

interface RuntimeRowProps {
  entry: Installation;
  labs: boolean;
  onChanged: () => void;
  onTerminal?: (id: string) => void;
  showFlag?: boolean;
}
export function RuntimeRow({
  entry,
  labs,
  onChanged,
  onTerminal,
  showFlag = true,
}: RuntimeRowProps) {
  const { t } = useTranslation('providers');
  const layer = useDataLayer();
  const { pending, failure, run } = useRuntimeAction();
  const [dialog, setDialog] = useState<'disclose' | 'revoke' | 'add' | 'trust'>();
  const close = () => setDialog(undefined);
  const name = entry.acpAgent?.name ?? t('runtime.name.' + family(entry.kind));
  const enabled = active(entry);
  const kind = entry.kind;
  const host = targetOf(entry.hostId);
  const local = layer.target !== 'pwa';
  const custom = family(kind) === 'acp';
  const review = entry.acpAgent;
  const needsTrust = custom && !review?.trusted;
  const pick = () =>
    run(async () => {
      const [path] = await pickGrants(layer, { kind: 'file' });
      if (path) await runCommand('runtimes.setPath', { kind, path });
    }, onChanged);
  const openInstaller = () =>
    run(
      () => runCommand('runtimes.openInstaller', { ...host, kind }),
      (result) => onTerminal?.(result.terminalId),
    );
  const setFlag = (on: boolean) => {
    if (on) {
      setDialog('disclose');
      return;
    }
    void run(() => runCommand('runtimes.setFlag', { kind, enabled: false }), onChanged);
  };
  const revoke = () =>
    run(
      () => runCommand('runtimes.revokeFullAccess', { runtime: protocol(kind), ...host }),
      onChanged,
    );
  return (
    <section aria-label={name} className="flex flex-col gap-2 py-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <h4 className="truncate font-medium">{name}</h4>
          <p className="text-xs text-fg-muted">
            {needsTrust
              ? t('runtime.untrusted')
              : !entry.installed
                ? t('runtime.missing')
                : entry.supported
                  ? t('runtime.installed')
                  : t('runtime.unsupported')}
            {entry.version && ' · ' + entry.version}
          </p>
        </div>
        {labs && showFlag && (
          <Switch
            checked={enabled}
            disabled={
              !local ||
              pending ||
              (!enabled &&
                (!entry.supported || !entry.installed || !entry.disclosureVersion || needsTrust))
            }
            aria-label={custom ? t('runtime.name.acp') : name}
            onCheckedChange={setFlag}
          />
        )}
      </div>
      {labs && entry.oneShot === false && (
        <p className="text-xs text-fg-muted">{t('runtime.degraded', { name })}</p>
      )}
      {!labs && !enabled && <p className="text-xs text-fg-muted">{t('runtime.labs')}</p>}
      {local && (
        <div className="flex flex-wrap gap-1">
          {review && needsTrust && (
            <Button size="sm" variant="secondary" onClick={() => setDialog('trust')}>
              {t('runtime.review')}
            </Button>
          )}
          {!needsTrust && (
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() =>
                void run(() => runCommand('runtimes.detect', { kind, ...host }), onChanged)
              }
            >
              {t('runtime.detect')}
            </Button>
          )}
          {entry.installable && !needsTrust && (
            <Button
              size="sm"
              variant="secondary"
              disabled={!onTerminal || pending}
              onClick={() => void openInstaller()}
            >
              {t('runtime.install')}
            </Button>
          )}
          {!custom && !host.hostId && (
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => void pick()}>
              {t('runtime.choose')}
            </Button>
          )}
          {usable(entry) && !needsTrust && (
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() => setDialog('add')}
            >
              {t('runtime.addLogin')}
            </Button>
          )}
        </div>
      )}
      {failure && (
        <p role="alert" className="text-xs text-danger">
          {failure}
        </p>
      )}
      {entry.credentials
        .filter((c) => c.hostId === entry.hostId)
        .map((login) => (
          <LoginRow
            key={login.id + '-' + login.status}
            entry={entry}
            login={login}
            local={local}
            onTerminal={onTerminal}
            onChanged={onChanged}
          />
        ))}
      {labs && showFlag && (
        <Button
          className="self-start"
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => setDialog('revoke')}
        >
          {t('runtime.revoke')}
        </Button>
      )}
      {dialog === 'disclose' && entry.installed && entry.supported && !needsTrust && !enabled && (
        <RuntimeDisclosure entry={entry} name={name} onClose={close} onChanged={onChanged} />
      )}
      {dialog === 'trust' && review && needsTrust && (
        <AcpReview agent={review} onClose={close} onChanged={onChanged} />
      )}
      {dialog === 'add' && usable(entry) && !needsTrust && (
        <LoginForm entry={entry} onClose={close} onChanged={onChanged} />
      )}
      <ConfirmDialog
        open={dialog === 'revoke'}
        onOpenChange={close}
        onConfirm={revoke}
        title={t('runtime.revokeTitle', { name: t('runtime.name.' + protocol(kind)) })}
        description={t('runtime.revokeHint', { target: host.hostId ?? t('runtime.local') })}
        confirmLabel={t('runtime.revoke')}
        cancelLabel={t('common:actions.cancel')}
        closeLabel={t('common:actions.close')}
      />
    </section>
  );
}
