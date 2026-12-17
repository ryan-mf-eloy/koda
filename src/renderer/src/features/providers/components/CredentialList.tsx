import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import { RadioGroup, Switch } from '@/design-system/primitives';
import { CredentialPlan } from '../runtimes/CredentialPlan';
import { setDefaultCredential, updateCredential } from '../lib/actions';

export interface CredentialListProps {
  provider: Provider;
}

/**
 * Every credential of a connection with more than one (L04 §5.2): the default as a radio, each
 * with "Use when at limit" (`rotateOnLimit`).
 */
export function CredentialList({ provider }: CredentialListProps) {
  const { t } = useTranslation('providers');
  if (
    !provider.credentials.length ||
    (provider.credentials.length === 1 &&
      !provider.credentials.some((c) => c.kind === 'cli' || !c.isDefault))
  )
    return null;
  const current = provider.credentials.find((credential) => credential.isDefault)?.id;

  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium text-fg-secondary">{t('credentials.title')}</span>
      <RadioGroup
        aria-label={t('credentials.default')}
        value={current}
        onValueChange={(id) => void setDefaultCredential(provider.id, id)}
        options={provider.credentials.map((credential) => ({
          value: credential.id,
          label: credential.label,
          disabled: credential.status !== 'ok',
          description: credential.masked ? (
            <span className="font-mono">{credential.masked}</span>
          ) : (
            t('runtime.state.' + credential.status)
          ),
        }))}
      />
      <ul className="flex flex-col gap-1.5">
        {provider.credentials.map((credential) => (
          <li key={credential.id} className="flex flex-wrap items-center justify-between gap-2">
            <Switch
              size="sm"
              checked={credential.rotateOnLimit}
              onCheckedChange={(rotateOnLimit) =>
                void updateCredential(credential.id, { rotateOnLimit })
              }
              label={
                <span className="text-xs text-fg-secondary">
                  {t('credentials.rotate', { label: credential.label })}
                </span>
              }
            />
            {credential.kind === 'cli' && (
              <CredentialPlan brand={provider.brand} credential={credential} />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
