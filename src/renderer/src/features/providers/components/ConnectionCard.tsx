import { CircleUserRound, KeyRound, LogIn, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import { services, useResource } from '@/services';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Field,
  Input,
  SegmentedControl,
  toast,
} from '@/design-system/primitives';
import { simulateConnectionTest } from '../lib/connection';
import { defaultBaseUrl, supportsSubscription } from '../lib/catalog';
import { useProviders } from '../store';
import { ApiKeyField } from './ApiKeyField';
import { TestConnectionButton } from './TestConnectionButton';

export interface ConnectionCardProps {
  provider: Provider;
}

/** Auth method, key (masked, reveal, replace), base URL and "Test connection". */
export function ConnectionCard({ provider }: ConnectionCardProps) {
  const { t } = useTranslation('providers');
  const setAuth = useProviders((state) => state.setAuth);
  const setBaseUrl = useProviders((state) => state.setBaseUrl);
  const saveKey = useProviders((state) => state.saveKey);
  const isCustom = useProviders((state) => state.customIds.includes(provider.id));
  const [editing, setEditing] = useState(false);
  const user = useResource(() => services.session.user(), []);
  const error = provider.status === 'error';

  const onSave = (key: string) => {
    saveKey(provider.id, key);
    setEditing(false);
    toast({ tone: 'success', title: t('toast.keySaved', { name: provider.name }) });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('connection.title')}</CardTitle>
        {supportsSubscription(provider.brand) && !isCustom ? (
          <SegmentedControl<Provider['auth']>
            size="sm"
            value={provider.auth}
            onValueChange={(auth) => setAuth(provider.id, auth)}
            aria-label={t('connection.method')}
            options={[
              {
                value: 'subscription',
                label: t('connection.subscription'),
                icon: <LogIn strokeWidth={1.75} />,
              },
              {
                value: 'api-key',
                label: t('connection.apiKey'),
                icon: <KeyRound strokeWidth={1.75} />,
              },
            ]}
          />
        ) : null}
      </CardHeader>
      <CardBody className="flex flex-col gap-4">
        {error ? (
          <div className="flex items-start gap-2.5 rounded-lg border border-danger-line bg-danger-soft p-3">
            <TriangleAlert strokeWidth={1.75} className="mt-0.5 size-4 shrink-0 text-danger" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-sm font-medium text-danger">{t('connection.invalidKey')}</span>
              <span className="text-xs text-fg-secondary">
                {t('connection.invalidKeyHint', { name: provider.name })}
              </span>
            </div>
            {!editing ? (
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
                  ? t('connection.signedInPlan', { plan: provider.plan })
                  : t('connection.signedIn')}
              </span>
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => toast({ title: t('toast.switchAccount') })}
            >
              {t('connection.switchAccount')}
            </Button>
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
            <Field label={t('connection.baseUrl')} optional optionalLabel={t('common:optional')}>
              <Input
                value={provider.baseUrl ?? ''}
                placeholder={defaultBaseUrl(provider.brand)}
                spellCheck={false}
                onChange={(event) => setBaseUrl(provider.id, event.target.value)}
                className="font-mono text-xs"
              />
            </Field>
          </>
        )}
        <TestConnectionButton
          resetKey={`${provider.maskedKey}-${provider.auth}`}
          run={() => simulateConnectionTest(provider)}
        />
      </CardBody>
    </Card>
  );
}
