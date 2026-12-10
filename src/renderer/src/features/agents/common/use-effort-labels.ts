import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { ReasoningEffort } from '@/domain';

/** Translated level names for `EffortSlider` and `EffortPill`. */
export function useEffortLabels(): Record<ReasoningEffort, string> {
  const { t } = useTranslation('agents');
  return useMemo(
    () => ({
      low: t('model.efforts.low.label'),
      medium: t('model.efforts.medium.label'),
      high: t('model.efforts.high.label'),
      max: t('model.efforts.max.label'),
    }),
    [t],
  );
}
