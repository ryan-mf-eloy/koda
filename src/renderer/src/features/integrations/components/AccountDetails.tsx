import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toKodaError } from '@/services/integrations';
import { useQuery } from '@/services/data/hooks';
import type { CatalogueItem, AccountView } from '@/services/integrations';
import { KODA_TARGET } from '@/services/target';
import { Button, Field, Input } from '@/design-system/primitives';
import { translateMessage } from '@/shared/i18n/translate-message';
import { changeIntegration, refreshIntegrations } from '../lib/commands';
import { saveEventKey, httpsLink } from '../lib/connection';
import { PostgresStatus } from './PostgresStatus';
import { HostGrants } from './HostGrants';

interface Props {
  integration: CatalogueItem;
  account: AccountView;
}
export function AccountDetails({ integration, account }: Props) {
  const { t } = useTranslation('integrations');
  const { id } = integration;
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const { data } = useQuery('integrations.get', { id });
  const guide = httpsLink(data?.methods.find((method) => method.type === 'token')?.guideUrl);
  const save = async (form: HTMLFormElement | null) => {
    setPending(true);
    setError(undefined);
    try {
      await saveEventKey(id, account.id, form);
      refreshIntegrations(id);
    } catch (caught) {
      setError(translateMessage(toKodaError(caught).messageRef));
    } finally {
      setPending(false);
    }
  };
  const eventKey =
    account.apiCredentialSet ||
    integration.kind === 'remote-mcp' ||
    integration.kind === 'local-mcp';
  return (
    <div className="flex flex-col gap-2 pb-3 text-xs text-fg-secondary">
      <PostgresStatus postgres={account.postgres} />
      {account.statusReason ? <p>{translateMessage(account.statusReason)}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {account.site} {account.region}
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            void changeIntegration('integrations.checkAccount', { id, accountId: account.id })
          }
        >
          {t('core.check')}
        </Button>
      </div>
      {account.uncoveredTools?.length ? (
        <p>
          {t('core.uncovered')} · {account.uncoveredTools.join(', ')}
        </p>
      ) : null}
      {eventKey && KODA_TARGET !== 'pwa' ? (
        <details
          onToggle={(event) => {
            if (!event.currentTarget.open) event.currentTarget.querySelector('form')?.reset();
          }}
        >
          <summary className="cursor-pointer">{t('core.events')}</summary>
          <form
            className="flex flex-col gap-2 py-2"
            onSubmit={(event) => {
              event.preventDefault();
              void save(event.currentTarget);
            }}
          >
            <Field label={t('core.events')}>
              <Input type="password" name="token" required autoComplete="off" spellCheck={false} />
            </Field>
            {account.apiScopes.length ? <p>{account.apiScopes.join(', ')}</p> : null}
            <div className="flex flex-wrap gap-2">
              {guide ? (
                <Button size="sm" asChild>
                  <a href={guide.href} target="_blank" rel="noreferrer">
                    {t('core.guide')}
                  </a>
                </Button>
              ) : null}
              <Button type="submit" size="sm" loading={pending}>
                {t('common:actions.save')}
              </Button>
              {account.apiCredentialSet ? (
                <Button size="sm" disabled={pending} onClick={() => void save(null)}>
                  {t('core.clear')}
                </Button>
              ) : null}
            </div>
            {error ? <p role="alert">{error}</p> : null}
          </form>
        </details>
      ) : null}
      <HostGrants id={id} account={account} />
    </div>
  );
}
