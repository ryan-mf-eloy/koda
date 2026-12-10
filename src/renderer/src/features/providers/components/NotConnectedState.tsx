import { ExternalLink, KeyRound } from 'lucide-react';
import { useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import { ModelIcon } from '@/design-system/brands';
import { Button, Input, toast } from '@/design-system/primitives';
import { looksLikeKey } from '../lib/mask';
import { useProviders } from '../store';
import { ProviderGlyph } from './ProviderGlyph';

export interface NotConnectedStateProps {
  provider: Provider;
}

const VERIFY_MS = 900;

/** Centred explainer with a key field for a provider that isn't connected yet. */
export function NotConnectedState({ provider }: NotConnectedStateProps) {
  const { t } = useTranslation('providers');
  const saveKey = useProviders((state) => state.saveKey);
  const [key, setKey] = useState('');
  const [verifying, setVerifying] = useState(false);

  const finish = useEffectEvent(() => {
    setVerifying(false);
    saveKey(provider.id, key.trim());
    toast({ tone: 'success', title: t('toast.connected', { name: provider.name }) });
  });

  useEffect(() => {
    if (!verifying) return;
    const timer = window.setTimeout(finish, VERIFY_MS);
    return () => window.clearTimeout(timer);
  }, [verifying]);

  return (
    <div className="mx-auto flex max-w-md animate-fade-up flex-col items-center gap-5 py-10 text-center">
      <ProviderGlyph provider={provider} size="xl" />
      <div className="flex flex-col gap-1.5">
        <h2 className="text-xl font-medium">{t('notConnected.title', { name: provider.name })}</h2>
        <p className="text-sm text-fg-muted">
          {t(`providerDescriptions.${provider.id}`, { defaultValue: provider.description })}
        </p>
      </div>
      <form
        className="flex w-full items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (looksLikeKey(key)) setVerifying(true);
        }}
      >
        <Input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={key}
          onChange={(event) => setKey(event.target.value)}
          placeholder={t('notConnected.placeholder', { name: provider.name })}
          aria-label={t('connection.apiKey')}
          leading={<KeyRound strokeWidth={1.75} className="size-3.5" />}
          containerClassName="flex-1"
          size="lg"
          className="font-mono"
        />
        <Button
          type="submit"
          size="lg"
          variant="primary"
          loading={verifying}
          disabled={!looksLikeKey(key) || verifying}
        >
          {t('common:actions.connect')}
        </Button>
      </form>
      <button
        type="button"
        onClick={() => toast({ title: t('toast.openedDocs', { name: provider.name }) })}
        className="-mt-2 flex items-center gap-1 text-xs text-info hover:underline"
      >
        {t('notConnected.whereKey')}
        <ExternalLink strokeWidth={1.75} className="size-3" />
      </button>
      {provider.models.length ? (
        <div className="flex w-full flex-col gap-1 pt-2 text-left">
          <p className="pb-1 text-sm font-medium">{t('notConnected.youGet')}</p>
          {provider.models.map((model) => (
            <div key={model.id} className="flex min-h-10 items-center gap-3">
              <ModelIcon
                model={model.slug}
                provider={provider.brand}
                size={20}
                label={null}
                color
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{model.name}</span>
                {model.description ? (
                  <span className="truncate text-xs text-fg-muted">{model.description}</span>
                ) : null}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
