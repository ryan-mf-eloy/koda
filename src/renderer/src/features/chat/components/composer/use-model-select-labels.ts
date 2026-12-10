import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { ModelSelectLabels } from '@/design-system/primitives';
import { formatCost, formatTokens } from '@/shared/lib/format';

/** Translated labels for the composer's `ModelSelect`. */
export function useModelSelectLabels(): ModelSelectLabels {
  const { t, i18n } = useTranslation('chat');
  const locale = i18n.language;
  return useMemo(
    () => ({
      placeholder: t('composer.modelTitle'),
      search: t('composer.searchModels'),
      empty: t('composer.noModels'),
      context: (tokens: number) =>
        t('composer.modelContext', { tokens: formatTokens(tokens, locale) }),
      price: (input: number, output: number) =>
        t('composer.modelPrice', {
          input: formatCost(input, locale),
          output: formatCost(output, locale),
        }),
      tier: {
        flagship: t('composer.tier.flagship'),
        balanced: t('composer.tier.balanced'),
        fast: t('composer.tier.fast'),
        local: t('composer.tier.local'),
      },
      offline: t('composer.modelOffline'),
    }),
    [t, locale],
  );
}
