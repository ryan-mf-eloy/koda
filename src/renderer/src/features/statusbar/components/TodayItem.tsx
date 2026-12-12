import { Coins } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AnimatedNumber } from '@/design-system/primitives';
import { formatCost, formatTokens } from '@/shared/lib/format';
import { todayMark } from '../lib/counts';
import { StatusItem } from './StatusItem';
import { TodayPopover } from './TodayPopover';

export interface TodayItemProps {
  tokens: number;
  /** Billed money only; `null` when unknown (L22 §5.1): "—", never a made-up figure. */
  costUsd: number | null;
  /** Requests with no price: the money is a lower bound (marked `≥`). */
  unpricedRequests: number;
  /** Requests whose usage was estimated: the figures are approximate (marked `~`). */
  estimatedRequests: number;
  measure?: boolean;
}

/** `1.8M tok · $14.62` — today's spend, as the Core measured it. */
export function TodayItem({
  tokens,
  costUsd,
  unpricedRequests,
  estimatedRequests,
  measure,
}: TodayItemProps) {
  const { t, i18n } = useTranslation('statusbar');
  const mark = todayMark({ unpricedRequests, estimatedRequests });
  const cost = (value: number) => `${mark}${formatCost(value, i18n.language)}`;

  // No aria-label: the numbers tween, and a label built from the final value would not match
  // the text on screen mid-tween. The button is named by its own text, prefixed for context.
  return (
    <StatusItem measure={measure} align="end" popover={<TodayPopover />}>
      <Coins strokeWidth={1.75} />
      {measure ? null : <span className="sr-only">{t('today.label')}: </span>}
      <span className="tabular">
        {estimatedRequests > 0 ? '~' : ''}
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
      {measure ? null : (
        <span className="sr-only">
          {unpricedRequests > 0 ? `${t('today.partialShort')} ` : ''}
          {estimatedRequests > 0 ? t('today.estimatedShort') : ''}
        </span>
      )}
      {costUsd === null ? (
        <span className="tabular">—</span>
      ) : measure ? (
        <span className="tabular">{cost(costUsd)}</span>
      ) : (
        <AnimatedNumber value={costUsd} format={cost} />
      )}
    </StatusItem>
  );
}
