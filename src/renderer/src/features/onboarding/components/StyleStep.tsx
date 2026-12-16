import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/design-system/primitives';
import type { Locale, ThemePreference } from '@/domain';
import { McpImportReview } from '@/features/integrations';
import { OnboardingLocalSearch } from '@/features/settings';
import { runCommand, useDataLayer } from '@/services';
import { usePreferences } from '@/shared/preferences';
import { StepHeading } from './StepHeading';
import { ThemeCard } from './ThemeCard';

const THEMES: ThemePreference[] = ['dark', 'light', 'system'];

/**
 * Step 4: theme and language, applied live through preferences (`settings.set`). Agents reply in
 * the chosen language too (`agentLocale`, L26 §5.9).
 */
export function StyleStep() {
  const layer = useDataLayer();
  const { t } = useTranslation('onboarding');
  const theme = usePreferences((state) => state.theme);
  const locale = usePreferences((state) => state.locale);
  const set = usePreferences((state) => state.set);
  return (
    <div className="flex flex-col gap-6">
      <StepHeading title={t('style.title')} description={t('style.description')} />
      <section className="flex flex-col gap-2.5">
        <h2 id="ob-theme" className="text-xs font-medium text-fg-secondary">
          {t('style.theme')}
        </h2>
        <div role="radiogroup" aria-labelledby="ob-theme" className="grid grid-cols-3 gap-3">
          {THEMES.map((value) => (
            <ThemeCard
              key={value}
              theme={value}
              label={t(`style.themes.${value}`)}
              selected={theme === value}
              onSelect={() => set({ theme: value })}
            />
          ))}
        </div>
      </section>
      <section className="flex flex-col gap-2.5">
        <h2 className="text-xs font-medium text-fg-secondary">{t('style.language')}</h2>
        <SegmentedControl<Locale>
          aria-label={t('style.language')}
          value={locale}
          onValueChange={(value) => {
            set({ locale: value });
            void runCommand('settings.set', { key: 'agentLocale', value }).catch(() => undefined);
          }}
          fullWidth
          options={[
            { value: 'en', label: 'English' },
            { value: 'pt-BR', label: 'Português (Brasil)' },
          ]}
        />
      </section>
      <OnboardingLocalSearch />
      {layer.target !== 'pwa' && <McpImportReview />}
    </div>
  );
}
