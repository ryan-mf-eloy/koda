import { ExternalLink, RefreshCw } from 'lucide-react';
import { useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ID, Integration, IntegrationAccount } from '@/domain';
import { Button, Dialog, toast } from '@/design-system/primitives';
import { useIntegrations } from '../store';
import { ConnectingStep } from './ConnectingStep';
import { ConnectScopesStep } from './ConnectScopesStep';
import { ConnectSuccessStep } from './ConnectSuccessStep';

type Step = 'scopes' | 'connecting' | 'success';

/** How long the simulated OAuth / key check takes. */
const CONNECT_MS = 1600;

/**
 * Connect, add another account, or sign an expired account in again:
 * scopes → waiting for the provider → success with an agent picker for that account.
 */
export function ConnectDialog() {
  const { t } = useTranslation('integrations');
  const connectId = useIntegrations((state) => state.connectId);
  const current = useIntegrations((state) =>
    state.integrations.find((item) => item.id === state.connectId),
  );
  const mode = useIntegrations((state) => state.connectMode);
  const openConnect = useIntegrations((state) => state.openConnect);
  const connect = useIntegrations((state) => state.connect);
  const grantAgents = useIntegrations((state) => state.grantAgents);

  const [shown, setShown] = useState<Integration | undefined>(current);
  const [openedFor, setOpenedFor] = useState<ID | null>(null);
  const [step, setStep] = useState<Step>('scopes');
  const [apiKey, setApiKey] = useState('');
  const [picked, setPicked] = useState<ID[]>([]);
  const [account, setAccount] = useState<IntegrationAccount | undefined>();

  // Reset the flow each time the dialog opens for an integration (adjusting state during render).
  if (connectId !== openedFor) {
    setOpenedFor(connectId);
    if (connectId !== null && current) {
      setStep('scopes');
      setApiKey('');
      setAccount(undefined);
      const target =
        mode.kind === 'reconnect'
          ? current.accounts.find((item) => item.id === mode.accountId)
          : undefined;
      setPicked(target ? target.agentIds : mode.kind === 'new' ? ['nova'] : []);
    }
  }
  if (current && current !== shown) setShown(current);
  const reconnect = mode.kind === 'reconnect';
  const target =
    mode.kind === 'reconnect'
      ? shown?.accounts.find((item) => item.id === mode.accountId)
      : undefined;

  const finishConnecting = useEffectEvent(() => {
    if (!shown) return;
    const added = connect(shown.id, mode);
    setAccount(added);
    setStep('success');
    toast({
      tone: 'success',
      title: t(
        `toast.${mode.kind === 'add' ? 'accountAdded' : reconnect ? 'reconnected' : 'connected'}`,
        {
          name: shown.name,
          account: added?.handle,
        },
      ),
    });
  });

  useEffect(() => {
    if (step !== 'connecting') return;
    const timer = window.setTimeout(finishConnecting, CONNECT_MS);
    return () => window.clearTimeout(timer);
  }, [step]);

  const close = () => openConnect(null);
  const finish = () => {
    if (shown && account) grantAgents(shown.id, picked, account.id);
    close();
  };

  const name = shown?.name ?? '';
  const apiKeyAuth = shown?.auth === 'api-key';
  const title =
    step === 'success'
      ? t(mode.kind === 'add' ? 'connect.accountAddedTitle' : 'connect.successTitle', { name })
      : t(`connect.titles.${mode.kind}`, { name });

  const footer =
    step === 'scopes' ? (
      <>
        <Button variant="ghost" onClick={close}>
          {t('common:actions.cancel')}
        </Button>
        {apiKeyAuth ? (
          <Button
            variant="primary"
            disabled={apiKey.trim().length < 8}
            onClick={() => setStep('connecting')}
          >
            {t('common:actions.connect')}
          </Button>
        ) : (
          <Button
            variant="primary"
            iconRight={
              reconnect ? <RefreshCw strokeWidth={1.75} /> : <ExternalLink strokeWidth={1.75} />
            }
            onClick={() => setStep('connecting')}
          >
            {t(reconnect ? 'attention.reconnect' : 'connect.continueWith', { name })}
          </Button>
        )}
      </>
    ) : step === 'connecting' ? (
      <Button variant="ghost" onClick={() => setStep('scopes')}>
        {t('common:actions.cancel')}
      </Button>
    ) : (
      <Button variant="primary" onClick={finish}>
        {t('common:actions.done')}
      </Button>
    );

  return (
    <Dialog
      open={connectId !== null && current !== undefined}
      onOpenChange={(open) => !open && close()}
      title={title}
      size="md"
      closeLabel={t('common:actions.close')}
      footer={shown ? footer : undefined}
    >
      {shown && step === 'scopes' ? (
        <ConnectScopesStep
          integration={shown}
          reconnect={reconnect}
          accountHandle={target?.handle}
          apiKey={apiKey}
          onApiKeyChange={setApiKey}
          onSubmit={() => apiKey.trim().length >= 8 && setStep('connecting')}
        />
      ) : null}
      {shown && step === 'connecting' ? (
        <ConnectingStep name={name} brand={shown.brand} apiKey={apiKeyAuth} />
      ) : null}
      {shown && step === 'success' ? (
        <ConnectSuccessStep account={account} picked={picked} onPickedChange={setPicked} />
      ) : null}
    </Dialog>
  );
}
