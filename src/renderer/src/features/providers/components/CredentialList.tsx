import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import { RadioGroup, Switch } from '@/design-system/primitives';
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
  if (provider.credentials.length < 2) return null;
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
          description: credential.masked ? (
            <span className="font-mono">{credential.masked}</span>
          ) : undefined,
        }))}
      />
      <ul className="flex flex-col gap-1.5">
        {provider.credentials.map((credential) => (
          <li key={credential.id}>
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
          </li>
        ))}
      </ul>
    </div>
  );
}
