import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { ModelSelectLabels } from '@/design-system/primitives';
import { formatCost, formatTokens } from '@/shared/lib/format';

/** Translated labels for the Defaults tab's `ModelSelect`s. */
export function useModelSelectLabels(): ModelSelectLabels {
  const { t, i18n } = useTranslation('providers');
  const locale = i18n.language;
  return useMemo(
    () => ({
      placeholder: t('defaults.pickModel'),
      search: t('defaults.searchModels'),
      empty: t('defaults.noModels'),
      context: (tokens: number) =>
        t('defaults.modelContext', { tokens: formatTokens(tokens, locale) }),
      price: (input: number, output: number) =>
        t('defaults.modelPrice', {
          input: formatCost(input, locale),
          output: formatCost(output, locale),
        }),
      tier: {
        flagship: t('tier.flagship'),
        balanced: t('tier.balanced'),
        fast: t('tier.fast'),
        local: t('tier.local'),
      },
      offline: t('defaults.offline'),
    }),
    [t, locale],
  );
}
