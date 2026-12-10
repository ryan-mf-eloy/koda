import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { ReasoningEffort } from '@/domain';

/** Translated effort level names (`common:effort.*`). */
export function useEffortLabels(): Record<ReasoningEffort, string> {
  const { t } = useTranslation('chat');
  return useMemo(
    () => ({
      low: t('common:effort.low'),
      medium: t('common:effort.medium'),
      high: t('common:effort.high'),
      max: t('common:effort.max'),
    }),
    [t],
  );
}
