import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { ModelSelectLabels } from '@/design-system/primitives';
import { formatCost, formatTokens } from '@/shared/lib/format';

/** Translated labels for the automation form's `ModelSelect`s. */
export function useModelSelectLabels(): ModelSelectLabels {
  const { t, i18n } = useTranslation('automations');
  const locale = i18n.language;
  return useMemo(
    () => ({
      placeholder: t('form.modelPick'),
      search: t('form.modelSearch'),
      empty: t('form.modelEmpty'),
      context: (tokens: number) => t('form.modelContext', { tokens: formatTokens(tokens, locale) }),
      price: (input: number, output: number) =>
        t('form.modelPrice', {
          input: formatCost(input, locale),
          output: formatCost(output, locale),
        }),
      tier: {
        flagship: t('form.tier.flagship'),
        balanced: t('form.tier.balanced'),
        fast: t('form.tier.fast'),
        local: t('form.tier.local'),
      },
      offline: t('form.modelOffline'),
    }),
    [t, locale],
  );
}
