import { Coins } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AnimatedNumber } from '@/design-system/primitives';
import { formatCost, formatTokens } from '@/shared/lib/format';
import { StatusItem } from './StatusItem';
import { TodayPopover } from './TodayPopover';

export interface TodayItemProps {
  tokens: number;
  costUsd: number;
  measure?: boolean;
}

/** `1.8M tok · $14.62` — today's spend, ticking up while agents work. */
export function TodayItem({ tokens, costUsd, measure }: TodayItemProps) {
  const { t, i18n } = useTranslation('statusbar');
  const cost = (value: number) => formatCost(value, i18n.language);

  // No aria-label: the numbers tween, and a label built from the final value would not match
  // the text on screen mid-tween. The button is named by its own text, prefixed for context.
  return (
    <StatusItem
      measure={measure}
      align="end"
      popover={<TodayPopover tokens={tokens} costUsd={costUsd} />}
    >
      <Coins strokeWidth={1.75} />
      {measure ? null : <span className="sr-only">{t('today.label')}: </span>}
      <span className="tabular">
        {measure ? (
          formatTokens(tokens, i18n.language)
        ) : (
          <AnimatedNumber value={tokens} format={(value) => formatTokens(value, i18n.language)} />
        )}{' '}
        {t('today.tokens')}
      </span>
      <span aria-hidden className="opacity-50">
        ·
      </span>
      {measure ? null : <span className="sr-only">, </span>}
      {measure ? (
        <span className="tabular">{cost(costUsd)}</span>
      ) : (
        <AnimatedNumber value={costUsd} format={cost} />
      )}
    </StatusItem>
  );
}
