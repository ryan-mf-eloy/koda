import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import { Button, toast } from '@/design-system/primitives';
import { useTimeouts } from '@/shared/hooks/use-timeouts';
import { cn } from '@/shared/lib/cn';
import { enabledCount } from '../lib/models';
import { ModelRow } from './ModelRow';

export interface ModelsSectionProps {
  provider: Provider;
}

const REFRESH_MS = 800;

/** The provider's models as quiet rows with on/off switches. */
export function ModelsSection({ provider }: ModelsSectionProps) {
  const { t } = useTranslation('providers');
  const [refreshing, setRefreshing] = useState(false);
  const { later } = useTimeouts();
  const usable = provider.status === 'connected';

  const refresh = () => {
    setRefreshing(true);
    later(() => {
      setRefreshing(false);
      toast({ title: t('toast.modelsUpToDate', { name: provider.name }) });
    }, REFRESH_MS);
  };

  return (
    <section aria-labelledby="provider-models" className="@container flex flex-col gap-2">
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <h3 id="provider-models" className="text-base font-medium">
            {t('models.title')}
          </h3>
          <p className="text-sm text-fg-secondary">
            {usable
              ? t('models.enabledOf', {
                  enabled: enabledCount(provider),
                  total: provider.models.length,
                })
              : t('models.unusable', { name: provider.name })}
          </p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          disabled={!usable || refreshing}
          onClick={refresh}
          icon={<RefreshCw strokeWidth={1.75} className={cn(refreshing && 'animate-spin')} />}
        >
          {t('models.refresh')}
        </Button>
      </header>
      {provider.models.length ? (
        <ul className="flex flex-col">
          {provider.models.map((model) => (
            <ModelRow key={model.id} model={model} provider={provider} />
          ))}
        </ul>
      ) : (
        <p className="py-4 text-sm text-fg-muted">{t('models.empty')}</p>
      )}
    </section>
  );
}
