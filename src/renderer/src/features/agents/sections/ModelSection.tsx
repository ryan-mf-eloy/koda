import { useTranslation } from 'react-i18next';
import { Collapsible, Meter, Select, Slider, Switch } from '@/design-system/primitives';
import { ProviderIcon } from '@/design-system/brands';
import { services, useResource } from '@/services';
import { formatPercent, formatTokens } from '@/shared/lib/format';
import { useDraft } from '../store/draft-context';
import { EffortControl } from '../common/EffortControl';
import { ModelPicker } from '../common/ModelPicker';
import { SectionFrame } from './SectionFrame';
import { SettingRow } from './SettingRow';

const NONE = 'none';

export function ModelSection() {
  const { t, i18n } = useTranslation('agents');
  const draft = useDraft((state) => state.draft);
  const set = useDraft((state) => state.set);
  const update = useDraft((state) => state.update);
  const providers = useResource(() => services.providers.list(), []);
  const connected = (providers.data ?? []).filter((provider) => provider.status === 'connected');
  const model = connected
    .flatMap((provider) => provider.models)
    .find((item) => item.id === draft.modelId);
  const used = model ? model.contextWindow * draft.contextUsage : 0;

  const fallbackOptions = [
    { value: NONE, label: t('model.noFallback') },
    ...connected.flatMap((provider) =>
      provider.models
        .filter((item) => item.enabled && item.id !== draft.modelId)
        .map((item) => ({
          value: item.id,
          label: item.name,
          description: provider.name,
          icon: <ProviderIcon brand={provider.brand} size={14} label={null} />,
        })),
    ),
  ];

  return (
    <SectionFrame section="model">
      <ModelPicker
        value={{ providerId: draft.providerId, modelId: draft.modelId }}
        onChange={(choice) => update((current) => ({ ...current, ...choice }))}
      />

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">{t('model.effort')}</h3>
        <EffortControl value={draft.effort} onChange={(effort) => set('effort', effort)} />
      </div>

      <div className="divide-y divide-line rounded-lg border border-line bg-surface">
        <SettingRow
          title={t('model.fallback')}
          description={t('model.fallbackHint')}
          control={
            <Select
              className="w-40 xl:w-56"
              value={draft.fallbackModelId ?? NONE}
              onValueChange={(value) => set('fallbackModelId', value === NONE ? null : value)}
              options={fallbackOptions}
            />
          }
        />
        <div className="flex flex-col gap-2 px-3 py-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-0.5">
              <span className="text-sm">{t('model.contextUsage')}</span>
              <span className="text-xs text-fg-muted tabular">
                {model
                  ? t('model.contextOf', {
                      used: formatTokens(used, i18n.language),
                      total: formatTokens(model.contextWindow, i18n.language),
                    })
                  : formatPercent(draft.contextUsage)}
              </span>
            </div>
            <Switch
              size="sm"
              checked={draft.autoCompact}
              onCheckedChange={(value) => set('autoCompact', value)}
              label={<span className="text-xs text-fg-secondary">{t('model.autoCompact')}</span>}
            />
          </div>
          <Meter
            value={draft.contextUsage}
            size="md"
            warnAt={0.75}
            criticalAt={0.9}
            aria-label={t('model.contextUsage')}
          />
        </div>
      </div>

      <Collapsible
        className="rounded-lg border border-line"
        trigger={(open) => (
          <button
            type="button"
            className="flex h-11 w-full items-center rounded-lg px-3 text-left text-sm outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span className="flex-1">{t('model.advanced')}</span>
            <span className="text-xs text-fg-muted">
              {open ? t('common:actions.collapse') : t('common:actions.expand')}
            </span>
          </button>
        )}
      >
        <div className="flex flex-col gap-5 border-t border-line px-3 py-4">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-sm">
              <span>{t('model.temperature')}</span>
              <span className="font-mono text-xs text-fg-muted">
                {draft.temperature.toFixed(1)}
              </span>
            </div>
            <Slider
              min={0}
              max={1}
              step={0.1}
              value={draft.temperature}
              onValueChange={(value) => set('temperature', value)}
              aria-label={t('model.temperature')}
              marks={[
                { value: 0, label: t('model.precise') },
                { value: 1, label: t('model.creative') },
              ]}
            />
          </div>
          <SettingRow
            className="px-0"
            title={t('model.maxOutput')}
            description={t('model.maxOutputHint')}
            control={
              <Select
                className="w-32"
                value={String(draft.maxOutputTokens)}
                onValueChange={(value) => set('maxOutputTokens', Number(value))}
                options={[4_000, 8_000, 16_000, 32_000, 64_000].map((value) => ({
                  value: String(value),
                  label: formatTokens(value, i18n.language),
                }))}
              />
            }
          />
        </div>
      </Collapsible>
    </SectionFrame>
  );
}
