import { CircleUserRound, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Field,
  Input,
  toast,
} from '@/design-system/primitives';
import { connectWithKey, providerCommands, uniqueLabel, useProfile } from '@/services';
import { errorText, reportError, setBaseUrl } from '../lib/actions';
import { defaultBaseUrl } from '../lib/catalog';
import { ApiKeyField } from './ApiKeyField';
import { CredentialList } from './CredentialList';
import { TestConnectionButton } from './TestConnectionButton';

export interface ConnectionCardProps {
  provider: Provider;
}

/**
 * The connection's key (masked hint, replace), its credentials, base URL and "Test connection".
 * "Use my subscription" is not offered (L04 §5.1: `cli` credentials arrive in M6); a connection
 * that already has one shows it signed in.
 */
export function ConnectionCard({ provider }: ConnectionCardProps) {
  const { t } = useTranslation('providers');
  const [editing, setEditing] = useState(false);
  const user = useProfile();
  const error = provider.status === 'error';
  const current = provider.credentials.find((credential) => credential.isDefault);

  const onSave = async (key: string): Promise<boolean> => {
    try {
      const outcome = await connectWithKey({
        connectionId: provider.id,
        brand: provider.brand,
        key,
        label: uniqueLabel(
          t('connection.apiKey'),
          provider.credentials.map((credential) => credential.label),
        ),
        ...(provider.brand === 'custom' && provider.baseUrl ? { baseUrl: provider.baseUrl } : {}),
        ...(current?.kind === 'api-key' ? { replace: current.id } : {}),
      });
      if (!outcome.ok) {
        toast({ tone: 'danger', title: errorText(outcome.code, outcome.params) });
        return false;
      }
      setEditing(false);
      toast({ tone: 'success', title: t('toast.keySaved', { name: provider.name }) });
      return true;
    } catch (caught) {
      reportError(caught);
      return false;
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('connection.title')}</CardTitle>
      </CardHeader>
      <CardBody className="flex flex-col gap-4">
        {error ? (
          <div className="flex items-start gap-2.5 rounded-lg border border-danger-line bg-danger-soft p-3">
            <TriangleAlert strokeWidth={1.75} className="mt-0.5 size-4 shrink-0 text-danger" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-sm font-medium text-danger">
                {current ? t('connection.invalidKey') : t('choose_default_credential')}
              </span>
              {current ? (
                <span className="text-xs text-fg-secondary">
                  {t('connection.invalidKeyHint', { name: provider.name })}
                </span>
              ) : null}
            </div>
            {!editing && current ? (
              <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                {t('connection.updateKey')}
              </Button>
            ) : null}
          </div>
        ) : null}

        {provider.auth === 'subscription' ? (
          <div className="flex items-center gap-3 rounded-lg border border-line bg-inset px-3 py-2.5">
            <CircleUserRound strokeWidth={1.75} className="size-5 shrink-0 text-fg-muted" />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-medium">{user.data?.email}</span>
              <span className="truncate text-xs text-fg-muted">
                {provider.plan
                  ? t('connection.signedInPlan', { plan: provider.plan.name })
                  : t('connection.signedIn')}
              </span>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-fg-secondary">
                {t('connection.apiKey')}
              </span>
              <ApiKeyField
                maskedKey={provider.maskedKey}
                editing={editing}
                onEditingChange={setEditing}
                onSave={onSave}
                invalid={error}
              />
            </div>
            <BaseUrlField provider={provider} />
          </>
        )}
        <CredentialList provider={provider} />
        {current ? (
          <TestConnectionButton
            resetKey={`${provider.maskedKey}-${current.id}`}
            run={() =>
              providerCommands.testConnection({ credentialId: current.id }).catch((caught) => {
                reportError(caught);
                return undefined;
              })
            }
          />
        ) : null}
      </CardBody>
    </Card>
  );
}

/** The base URL, saved when the field loses focus (`providers.updateConnection`). */
export function BaseUrlField({ provider, hint }: { provider: Provider; hint?: string }) {
  const { t } = useTranslation('providers');
  const [draft, setDraft] = useState(provider.baseUrl ?? '');
  const optional = provider.brand !== 'custom';
  return (
    <Field
      label={t('connection.baseUrl')}
      optional={optional && !hint}
      optionalLabel={t('common:optional')}
      hint={hint}
    >
      <Input
        value={draft}
        placeholder={defaultBaseUrl(provider.brand)}
        spellCheck={false}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft.trim() !== (provider.baseUrl ?? '')) void setBaseUrl(provider.id, draft);
        }}
        className="font-mono text-xs"
      />
    </Field>
  );
}
