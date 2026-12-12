import { useTranslation } from 'react-i18next';
import {
  Collapsible,
  Field,
  Meter,
  ModelSelect,
  Select,
  Slider,
  Switch,
} from '@/design-system/primitives';
import { resolveModelEffort } from '@/features/providers';
import { useProviderViews } from '@/services';
import { useAgentContextUsage } from '@/shared/agents';
import { formatPercent, formatTokens } from '@/shared/lib/format';
import { useDraft } from '../store/draft-context';
import { EffortControl } from '../common/EffortControl';
import { ModelPicker } from '../common/ModelPicker';
import { useModelSelectLabels } from '@/shared/models';
import { SectionFrame } from './SectionFrame';
import { SettingRow } from './SettingRow';

export function ModelSection() {
  const { t, i18n } = useTranslation('agents');
  const draft = useDraft((state) => state.draft);
  const set = useDraft((state) => state.set);
  const update = useDraft((state) => state.update);
  const labels = useModelSelectLabels();
  const providers = useProviderViews();
  const connected = (providers.data ?? []).filter((provider) => provider.status === 'connected');
  const model = connected
    .flatMap((provider) => provider.models)
    .find((item) => item.id === draft.modelId);
  // The Core's live snapshot (`agents.live`); `null` while it has none: unknown, never a made-up 0.
  const share = useAgentContextUsage(draft);

  // The fallback is any other model: the main one is left out of the list.
  const fallbackProviders = (providers.data ?? []).map((provider) => ({
    ...provider,
    models: provider.models.filter((item) => item.id !== draft.modelId),
  }));

  return (
    <SectionFrame section="model">
      <Field label={t('model.model')}>
        <ModelPicker
          value={{ providerId: draft.providerId, modelId: draft.modelId }}
          onChange={(choice) => {
            update((current) => ({ ...current, ...choice }));
            // L04 §5.6: the saved level is rounded to the new model's ladder, with a toast.
            const name = connected
              .flatMap((provider) => provider.models)
              .find((item) => item.id === choice.modelId)?.name;
            void resolveModelEffort(choice.modelId, draft.effort, name).then((effort) => {
              if (effort !== draft.effort) set('effort', effort);
            });
          }}
        />
      </Field>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">{t('model.effort')}</h3>
        <EffortControl
          value={draft.effort}
          modelId={draft.modelId}
          onChange={(effort) => set('effort', effort)}
        />
      </div>

      <div className="divide-y divide-line rounded-lg border border-line bg-surface">
        <SettingRow
          title={t('model.fallback')}
          description={t('model.fallbackHint')}
          control={
            <ModelSelect
              variant="field"
              size="sm"
              className="w-48 xl:w-60"
              aria-label={t('model.fallback')}
              providers={fallbackProviders}
              value={draft.fallbackModelId}
              onValueChange={(value) => set('fallbackModelId', value)}
              labels={labels}
              inherit={{ label: t('model.noFallback') }}
              align="end"
            />
          }
        />
        <div className="flex flex-col gap-2 px-3 py-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-0.5">
              <span className="text-sm">{t('model.contextUsage')}</span>
              <span className="text-xs text-fg-muted tabular">
                {share === null
                  ? '—'
                  : model
                    ? t('model.contextOf', {
                        used: formatTokens(model.contextWindow * share, i18n.language),
                        total: formatTokens(model.contextWindow, i18n.language),
                      })
                    : formatPercent(share)}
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
            value={share ?? 0}
            size="md"
            warnAt={0.75}
            criticalAt={0.9}
            {...(share === null ? {} : { 'aria-label': t('model.contextUsage') })}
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
