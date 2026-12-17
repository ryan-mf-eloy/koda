import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ConnectMode, ConnectMethod } from '@/services/integrations';
import { useConnection, useQuery } from '@/services/data/hooks';
import type { CatalogueItem } from '@/services/integrations';
import { Button, ComingSoon, Skeleton } from '@/design-system/primitives';
import { translateMessage } from '@/shared/i18n/translate-message';
import { supported } from '../lib/connection';
import { GithubNotice } from './GithubNotice';
import { ConnectionFields } from './ConnectionFields';
import { ConnectScopesStep } from './ConnectScopesStep';

interface Props {
  integration: CatalogueItem;
  mode: ConnectMode;
  start: (method: ConnectMethod, form: HTMLFormElement) => void;
  pending: boolean;
}
export function MethodForm({ integration, mode, start, pending }: Props) {
  const { t } = useTranslation('integrations');
  const { capabilities } = useConnection();
  const [choice, setChoice] = useState<number>();
  const { data, status, error, refetch } = useQuery(
    'integrations.connectMethods',
    { id: integration.id, mode },
    { enabled: integration.available },
  );
  if (!integration.available || !canStart(capabilities)) return <ComingSoon />;
  if (status === 'loading') return <Skeleton lines={3} />;
  if (!data?.length) return <ComingSoon errorKey={error?.code} onRetry={refetch} />;
  const { selection, method } = selectedMethod(data, choice);
  const target = reconnectTarget(integration, mode);
  return (
    <form
      className="flex flex-col gap-4"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        if (method && !pending) start(method, e.currentTarget);
      }}
    >
      {integration.verification === 'failed' ? (
        <p role="alert" className="text-sm text-warning">
          {t('core.failed')}
        </p>
      ) : null}
      {integration.id === 'github' ? <GithubNotice /> : null}
      <ConnectScopesStep
        integration={integration}
        reconnect={mode.kind === 'reconnect'}
        accountHandle={target.handle}
      />
      <fieldset className="flex flex-col gap-2" disabled={pending}>
        <legend className="mb-2 text-sm font-medium">{t('core.method')}</legend>
        {data.map((option, index) => (
          <label key={index} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="method"
              value={index}
              checked={method === option}
              disabled={!supported(option)}
              onChange={() => setChoice(index)}
            />
            {t(`core.methods.${option.type}`)}
            {option.fields?.some((f) => f.name === 'applicationKey') ? (
              <span>{t('core.applicationKey')}</span>
            ) : null}
            {option.type === 'authorize-token' &&
            option.fields?.some((f) => f.name === 'apiKey') ? (
              <span>{t('core.ownApiKey')}</span>
            ) : null}
            {option.reason ? (
              <span className="text-xs text-fg-muted">{translateMessage(option.reason)}</span>
            ) : !supported(option) ? (
              <span>{t('core.later')}</span>
            ) : null}
          </label>
        ))}
        {method ? (
          <ConnectionFields
            key={selection}
            integration={integration}
            method={method}
            accountId={target.id}
          />
        ) : null}
      </fieldset>
      <Button type="submit" variant="primary" loading={pending} disabled={!method}>
        {mode.kind === 'reconnect'
          ? t('attention.reconnect')
          : t('connect.continueWith', { name: integration.name })}
      </Button>
    </form>
  );
}

function reconnectTarget(integration: CatalogueItem, mode: ConnectMode) {
  const account =
    mode.kind === 'reconnect'
      ? integration.accounts.find((row) => row.id === mode.accountId)
      : undefined;
  return { id: account?.id, handle: account?.handle };
}

function selectedMethod(methods: ConnectMethod[], choice?: number) {
  const preferred = methods.findIndex((item) => item.preferred && supported(item));
  const selection = choice ?? (preferred >= 0 ? preferred : methods.findIndex(supported));
  const method = methods[selection];
  return { selection, method: method && supported(method) ? method : undefined };
}

function canStart(capabilities: ReadonlySet<string> | null) {
  return (
    capabilities === null ||
    (capabilities.has('integrations.connectFlow') && capabilities.has('integrations.startConnect'))
  );
}
