import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { ModelSelectLabels } from '@/design-system/primitives';
import { formatCost, formatTokens } from '@/shared/lib/format';

/** Translated labels for `ModelSelect`; local models (no price) read "Runs locally · free". */
export function useModelSelectLabels(): ModelSelectLabels {
  const { t, i18n } = useTranslation('agents');
  const lang = i18n.language;
  return useMemo(
    () => ({
      placeholder: t('model.placeholder'),
      search: t('model.search'),
      empty: t('model.empty'),
      context: (tokens) => t('model.contextWindow', { value: formatTokens(tokens, lang) }),
      price: (input, output) =>
        input === 0 && output === 0
          ? t('model.free')
          : t('model.price', { input: formatCost(input, lang), output: formatCost(output, lang) }),
      tier: {
        flagship: t('model.tiers.flagship'),
        balanced: t('model.tiers.balanced'),
        fast: t('model.tiers.fast'),
        local: t('model.tiers.local'),
      },
      offline: t('model.offline'),
    }),
    [t, lang],
  );
}
