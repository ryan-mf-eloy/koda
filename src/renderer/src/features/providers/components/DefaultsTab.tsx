import { useTranslation } from 'react-i18next';
import type { ReasoningEffort } from '@/domain';
import { Card, EffortSlider, ModelSelect, PageBody, Switch } from '@/design-system/primitives';
import { useProviders, type DefaultRole } from '../store';
import { DefaultRoleRow } from './DefaultRoleRow';
import { useModelSelectLabels } from './use-model-select-labels';

const efforts: ReasoningEffort[] = ['low', 'medium', 'high', 'max'];
const roles: DefaultRole[] = ['chat', 'coding', 'fast', 'title'];

/** Which model does what by default, the fallback, and default reasoning effort. */
export function DefaultsTab() {
  const { t } = useTranslation('providers');
  const fallback = useProviders((state) => state.fallback);
  const setFallback = useProviders((state) => state.setFallback);
  const effort = useProviders((state) => state.defaultEffort);
  const setDefaultEffort = useProviders((state) => state.setDefaultEffort);
  const effortLabels = Object.fromEntries(
    efforts.map((value) => [value, t(`common:effort.${value}`)]),
  ) as Record<ReasoningEffort, string>;
  const providers = useProviders((state) => state.providers);
  const labels = useModelSelectLabels();

  return (
    <PageBody maxWidth="md" className="flex flex-col gap-10 px-8 pt-8 pb-12">
      <section aria-labelledby="defaults-roles" className="flex flex-col gap-3">
        <div className="flex flex-col">
          <h2 id="defaults-roles" className="text-lg font-medium">
            {t('defaults.title')}
          </h2>
          <p className="text-sm text-fg-secondary">{t('defaults.description')}</p>
        </div>
        <Card className="divide-y divide-line p-0">
          {roles.map((role) => (
            <DefaultRoleRow key={role} role={role} />
          ))}
        </Card>
      </section>

      <section aria-labelledby="defaults-behaviour" className="flex flex-col gap-3">
        <h2 id="defaults-behaviour" className="text-lg font-medium">
          {t('defaults.behaviour')}
        </h2>
        <Card className="divide-y divide-line p-0">
          <div className="flex min-h-13 flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
            <div className="flex min-w-0 flex-1 flex-col">
              <label htmlFor="fallback-switch" className="text-sm font-medium">
                {t('defaults.fallback')}
              </label>
              <p className="text-sm text-fg-secondary">{t('defaults.fallbackHint')}</p>
            </div>
            <div className="flex items-center gap-3">
              <ModelSelect
                providers={providers}
                value={fallback.modelId}
                disabled={!fallback.enabled}
                onValueChange={(modelId) => {
                  if (modelId) setFallback({ modelId });
                }}
                labels={labels}
                align="end"
                aria-label={t('defaults.fallbackModel')}
                className="w-64"
              />
              <Switch
                id="fallback-switch"
                checked={fallback.enabled}
                onCheckedChange={(enabled) => setFallback({ enabled })}
              />
            </div>
          </div>
          <div className="flex min-h-13 flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm font-medium">{t('defaults.effort')}</span>
              <p className="text-sm text-fg-secondary">{t('defaults.effortHint')}</p>
            </div>
            <EffortSlider
              value={effort}
              onValueChange={setDefaultEffort}
              labels={effortLabels}
              aria-label={t('defaults.effort')}
              startLabel={t('defaults.faster')}
              endLabel={t('defaults.smarter')}
              size="sm"
              className="w-64"
            />
          </div>
        </Card>
      </section>
    </PageBody>
  );
}
