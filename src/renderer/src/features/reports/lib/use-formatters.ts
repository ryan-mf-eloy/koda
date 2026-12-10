import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { formatCost, formatPercent, formatTokens } from '@/shared/lib/format';

/** Locale-bound number formatters for the reports screens (all backed by shared/lib/format). */
export function useFormatters() {
  const { i18n } = useTranslation();
  const locale = i18n.language;
  return useMemo(
    () => ({
      locale,
      cost: (usd: number) => formatCost(usd, locale),
      tokens: (value: number) => formatTokens(value),
      percent: (ratio: number) => formatPercent(ratio),
      /** Requests and other counts: compact like tokens ("18.2k"). */
      count: (value: number) => formatTokens(value),
    }),
    [locale],
  );
}
