import { CircleAlert, CircleCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { brandLabel } from '@/design-system/brands';
import { Button, Field, Input } from '@/design-system/primitives';
import type { KeyStatus, ProviderChoice } from '../lib/onboarding-reducer';

export interface KeyFormProps {
  provider: ProviderChoice;
  value: string;
  status: KeyStatus;
  onChange: (key: string) => void;
  onTest: () => void;
}

/** The key field (or local detection for Ollama) with a simulated Test. */
export function KeyForm({ provider, value, status, onChange, onTest }: KeyFormProps) {
  const { t } = useTranslation('onboarding');
  const local = provider === 'ollama';
  const name = provider === 'other' ? t('connect.other') : brandLabel(provider);

  const result =
    status === 'ok' ? (
      <p className="flex animate-fade-in items-center gap-1.5 text-xs text-success">
        <CircleCheck strokeWidth={1.75} className="size-3.5" />
        {local ? t('connect.detected') : t('connect.ok', { name })}
      </p>
    ) : status === 'invalid' ? (
      <p className="flex animate-fade-in items-center gap-1.5 text-xs text-danger">
        <CircleAlert strokeWidth={1.75} className="size-3.5" />
        {t('connect.invalid')}
      </p>
    ) : null;

  if (local) {
    return (
      <div className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
        <p className="text-sm text-fg-secondary">{t('connect.local')}</p>
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            loading={status === 'testing'}
            disabled={status === 'ok'}
            onClick={onTest}
          >
            {t('connect.detect')}
          </Button>
          {result}
        </div>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4"
      onSubmit={(event) => {
        event.preventDefault();
        onTest();
      }}
    >
      <Field
        label={t('connect.keyLabel', { name })}
        hint={result ? undefined : t('connect.keyHint')}
      >
        <div className="flex gap-2">
          <Input
            type="password"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            value={value}
            invalid={status === 'invalid'}
            placeholder={t('connect.keyPlaceholder')}
            onChange={(event) => onChange(event.target.value)}
            containerClassName="flex-1"
            className="font-mono"
          />
          <Button
            type="submit"
            variant="secondary"
            loading={status === 'testing'}
            disabled={!value.trim() || status === 'ok'}
          >
            {t('connect.test')}
          </Button>
        </div>
      </Field>
      {result}
    </form>
  );
}
