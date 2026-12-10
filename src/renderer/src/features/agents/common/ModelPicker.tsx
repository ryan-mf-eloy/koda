import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import { ProviderIcon } from '@/design-system/brands';
import { Badge, Skeleton, Tabs } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { ModelCard } from './ModelCard';

export interface ModelChoice {
  providerId: string;
  modelId: string;
}

export interface ModelPickerProps {
  value: ModelChoice;
  onChange: (next: ModelChoice) => void;
}

const usable = (provider: Provider) => provider.status === 'connected';

/** Provider tabs over a grid of model cards with context window and price. */
export function ModelPicker({ value, onChange }: ModelPickerProps) {
  const { t } = useTranslation('agents');
  const providers = useResource(() => services.providers.list(), []);

  if (providers.status !== 'ready') {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-8 w-80" />
        <div className="grid grid-cols-2 gap-2">
          <Skeleton className="h-24 rounded-lg" />
          <Skeleton className="h-24 rounded-lg" />
        </div>
      </div>
    );
  }

  const current = providers.data.find((provider) => provider.id === value.providerId);
  const models = (current?.models ?? []).filter((model) => model.enabled);

  return (
    <div className="flex flex-col gap-3">
      <Tabs
        variant="pill"
        size="sm"
        className="h-auto max-w-full flex-wrap self-start"
        label={t('model.provider')}
        value={value.providerId}
        onValueChange={(providerId) => {
          const provider = providers.data.find((item) => item.id === providerId);
          const first = provider?.models.find((model) => model.enabled);
          if (first) onChange({ providerId, modelId: first.id });
        }}
        items={providers.data.map((provider) => ({
          value: provider.id,
          disabled: !usable(provider),
          icon: <ProviderIcon brand={provider.brand} size={14} label={null} />,
          label: provider.name,
        }))}
      />
      {current && !usable(current) ? (
        <Badge tone="warning">{t('model.providerOffline')}</Badge>
      ) : null}
      <div
        role="radiogroup"
        aria-label={t('model.model')}
        className="grid grid-cols-[repeat(auto-fill,minmax(min(15rem,100%),1fr))] gap-2"
      >
        {models.map((model) => (
          <ModelCard
            key={model.id}
            model={model}
            selected={model.id === value.modelId}
            onSelect={() => onChange({ providerId: value.providerId, modelId: model.id })}
          />
        ))}
      </div>
    </div>
  );
}
