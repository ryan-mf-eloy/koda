import { Check, KeyRound, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Integration } from '@/domain';
import { Badge, Field, Input } from '@/design-system/primitives';
import { useCatalogText } from '../lib/use-catalog-text';
import { BrandTile } from './BrandTile';
import { KodaLink } from './KodaLink';

export interface ConnectScopesStepProps {
  integration: Integration;
  reconnect: boolean;
  /** Account being signed in again. */
  accountHandle?: string;
  apiKey: string;
  onApiKeyChange: (value: string) => void;
  onSubmit: () => void;
}

/** Step 1: what Koda will be able to do, plus the API key field when the integration needs one. */
export function ConnectScopesStep({
  integration,
  reconnect,
  accountHandle,
  apiKey,
  onApiKeyChange,
  onSubmit,
}: ConnectScopesStepProps) {
  const { t } = useTranslation('integrations');
  const text = useCatalogText();
  const apiKeyAuth = integration.auth === 'api-key';

  return (
    <div className="flex flex-col gap-4">
      <KodaLink>
        <BrandTile brand={integration.brand} size="xl" />
      </KodaLink>

      {reconnect ? (
        <div className="flex items-start gap-2.5 rounded-lg border border-warning-line bg-warning-soft p-3">
          <TriangleAlert strokeWidth={1.75} className="mt-0.5 size-4 shrink-0 text-warning" />
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium">{t('attention.title')}</span>
            <span className="text-xs text-fg-secondary">
              {t('attention.description', {
                name: integration.name,
                account: accountHandle ?? integration.name,
              })}
            </span>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium text-fg-secondary">
          {t('connect.willBeAble', { name: integration.name })}
        </p>
        <ul className="flex flex-col gap-1.5">
          {integration.scopes.map((scope) => (
            <li key={scope.id} className="flex items-start gap-2">
              <Check strokeWidth={1.75} className="mt-0.5 size-3.5 shrink-0 text-success" />
              <span className="flex min-w-0 flex-col">
                <span className="flex items-center gap-1.5 text-sm">
                  {text.scope(integration.id, scope).label}
                  {scope.risky ? (
                    <Badge tone="warning" size="sm" dot>
                      {t('risky')}
                    </Badge>
                  ) : null}
                </span>
                <span className="text-xs text-fg-muted">
                  {text.scope(integration.id, scope).description}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>

      {apiKeyAuth ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <Field label={t('connect.apiKey')} hint={t('connect.apiKeyHint')}>
            <Input
              autoFocus
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={apiKey}
              onChange={(event) => onApiKeyChange(event.target.value)}
              placeholder={t('connect.apiKeyPlaceholder', { name: integration.name })}
              leading={<KeyRound strokeWidth={1.75} className="size-3.5 text-fg-muted" />}
              className="font-mono"
            />
          </Field>
        </form>
      ) : null}

      <p className="flex items-center gap-1.5 text-xs text-fg-muted">
        <ShieldCheck strokeWidth={1.75} className="size-3.5 shrink-0" />
        {t('connect.changeLater')}
      </p>
    </div>
  );
}
