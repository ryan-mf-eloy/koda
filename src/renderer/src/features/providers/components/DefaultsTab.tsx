import { Code2, MessageSquare, Type, Zap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ReasoningEffort } from '@/domain';
import { Card, Combobox, PageBody, SegmentedControl, Switch } from '@/design-system/primitives';
import { useProviders } from '../store';
import { DefaultRoleCard } from './DefaultRoleCard';
import { useModelOptions } from './useModelOptions';

const efforts: ReasoningEffort[] = ['low', 'medium', 'high', 'max'];

/** Which model does what by default, the fallback, and default reasoning effort. */
export function DefaultsTab() {
  const { t } = useTranslation('providers');
  const fallback = useProviders((state) => state.fallback);
  const setFallback = useProviders((state) => state.setFallback);
  const effort = useProviders((state) => state.defaultEffort);
  const setDefaultEffort = useProviders((state) => state.setDefaultEffort);
  const fallbackOptions = useModelOptions(fallback.modelId);

  return (
    <PageBody maxWidth="md" className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-sm font-medium">{t('defaults.title')}</h2>
          <p className="text-xs text-fg-muted">{t('defaults.description')}</p>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <DefaultRoleCard kind="chat" icon={MessageSquare} />
          <DefaultRoleCard kind="coding" icon={Code2} />
          <DefaultRoleCard kind="fast" icon={Zap} />
          <DefaultRoleCard kind="title" icon={Type} />
        </div>
      </section>
      <Card className="divide-y divide-line">
        <div className="flex flex-col gap-3 p-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-0.5">
              <label htmlFor="fallback-switch" className="text-sm font-medium">
                {t('defaults.fallback')}
              </label>
              <p className="text-xs text-fg-muted">{t('defaults.fallbackHint')}</p>
            </div>
            <Switch
              id="fallback-switch"
              checked={fallback.enabled}
              onCheckedChange={(enabled) => setFallback({ enabled })}
            />
          </div>
          <Combobox
            value={fallback.modelId}
            disabled={!fallback.enabled}
            onValueChange={(modelId) => setFallback({ modelId })}
            options={fallbackOptions}
            aria-label={t('defaults.fallback')}
            searchPlaceholder={t('defaults.searchModels')}
            emptyText={t('models.noMatch')}
            className="max-w-sm"
          />
        </div>
        <div className="flex min-h-11 items-center justify-between gap-4 p-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium">{t('defaults.effort')}</span>
            <p className="text-xs text-fg-muted">{t('defaults.effortHint')}</p>
          </div>
          <SegmentedControl<ReasoningEffort>
            value={effort}
            onValueChange={setDefaultEffort}
            aria-label={t('defaults.effort')}
            options={efforts.map((value) => ({ value, label: t(`common:effort.${value}`) }))}
          />
        </div>
      </Card>
    </PageBody>
  );
}
