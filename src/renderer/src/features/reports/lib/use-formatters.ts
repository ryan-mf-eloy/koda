import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { formatCost, formatCostTick, formatPercent, formatTokens } from '@/shared/lib/format';

/** Locale-bound number formatters for the reports screens (all backed by shared/lib/format). */
export function useFormatters() {
  const { i18n } = useTranslation();
  const locale = i18n.language;
  return useMemo(
    () => ({
      locale,
      /** "$" in English, "US$" in Portuguese: the prefix for money inputs. */
      currency:
        new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' })
          .formatToParts(0)
          .find((part) => part.type === 'currency')?.value ?? '$',
      cost: (usd: number) => formatCost(usd, locale),
      /** Chart axis labels: "$50" rather than "$50.00". */
      costTick: (usd: number) => formatCostTick(usd, locale),
      /** Whole-dollar amounts such as budget limits and presets ("$1,000"). */
      wholeCost: (usd: number) => formatCost(Math.round(usd), locale).replace(/[.,]00(?=\D*$)/, ''),
      tokens: (value: number) => formatTokens(value, locale),
      percent: (ratio: number) => formatPercent(ratio),
      /** Requests and other counts: compact like tokens ("18.2k"). */
      count: (value: number) => formatTokens(value, locale),
    }),
    [locale],
  );
}
