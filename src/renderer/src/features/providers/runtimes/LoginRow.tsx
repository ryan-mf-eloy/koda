import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OutputOf } from '@/services';
import { Button, ConfirmDialog } from '@/design-system/primitives';
import { providerCommands, runCommand } from '@/services';
import { usable, type Installation, type RuntimeLogin } from './installations';
import { useRuntimeAction } from './use-runtime-action';

interface LoginRowProps {
  entry: Installation;
  login: RuntimeLogin;
  local: boolean;
  onTerminal?: (id: string) => void;
  onChanged: () => void;
}
export function LoginRow({ entry, login, local, onTerminal, onChanged }: LoginRowProps) {
  const { t } = useTranslation('providers');
  const [remove, setRemove] = useState(false);
  const [probe, setProbe] = useState<OutputOf<'runtimes.probe'>['value']>();
  const { pending, failure, run } = useRuntimeAction();
  const credential = { credentialId: login.id };
  const disabled = !usable(entry) || pending;
  const check = () => {
    setProbe(undefined);
    void run(
      () => runCommand('runtimes.probe', credential),
      (result) => {
        setProbe(result);
        onChanged();
      },
    );
  };
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 truncate font-medium">{login.label}</span>
        <span className="text-xs text-fg-muted">{t('runtime.state.' + login.status)}</span>
        {login.isolated !== undefined && (
          <span className="text-xs text-fg-muted">
            {t(login.isolated ? 'runtime.isolated' : 'runtime.system')}
          </span>
        )}
      </div>
      {login.sameAccountAsSystem && (
        <p className="text-xs text-warning">{t('runtime.duplicate')}</p>
      )}
      {probe && (
        <p role="status" className="text-xs text-fg-secondary">
          {probe.signedIn
            ? [probe.account, probe.plan, t('runtime.models', { count: probe.models })]
                .filter(Boolean)
                .join(' · ')
            : t('runtime.state.signed-out')}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1">
        {entry.loginAvailable !== false && local && (
          <Button
            size="sm"
            variant="secondary"
            disabled={disabled || !onTerminal || entry.loginAvailable !== true}
            onClick={() =>
              void run(
                () => runCommand('runtimes.signIn', credential),
                (r) => {
                  setProbe(undefined);
                  onTerminal?.(r.terminalId);
                },
              )
            }
          >
            {t('runtime.signIn')}
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={disabled} onClick={check}>
          {t('runtime.probe')}
        </Button>
        {local && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setRemove(true)}>
            {t('runtime.remove')}
          </Button>
        )}
      </div>
      {failure && (
        <p role="alert" className="text-xs text-danger">
          {failure}
        </p>
      )}
      <ConfirmDialog
        open={remove}
        onOpenChange={setRemove}
        title={t('runtime.removeTitle', { name: login.label })}
        description={t(login.isolated === true ? 'runtime.removeIsolated' : 'runtime.removeHint')}
        closeLabel={t('common:actions.close')}
        cancelLabel={t('common:actions.cancel')}
        confirmLabel={t('runtime.remove')}
        onConfirm={() => run(() => providerCommands.removeCredential(login.id, true), onChanged)}
      />
    </div>
  );
}
