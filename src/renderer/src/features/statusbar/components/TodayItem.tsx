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

  return (
    <StatusItem
      measure={measure}
      align="end"
      label={`${t('today.label')}: ${formatTokens(tokens, i18n.language)} ${t('today.tokens')}, ${cost(costUsd)}`}
      popover={<TodayPopover tokens={tokens} costUsd={costUsd} />}
    >
      <Coins strokeWidth={1.75} />
      <span className="tabular">
        {measure ? (
          formatTokens(tokens, i18n.language)
        ) : (
          <AnimatedNumber value={tokens} format={(value) => formatTokens(value, i18n.language)} />
        )}{' '}
        {t('today.tokens')}
      </span>
      <span className="opacity-50">·</span>
      {measure ? (
        <span className="tabular">{cost(costUsd)}</span>
      ) : (
        <AnimatedNumber value={costUsd} format={cost} />
      )}
    </StatusItem>
  );
}
