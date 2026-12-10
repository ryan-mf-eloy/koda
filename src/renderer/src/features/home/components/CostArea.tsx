import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { UsagePoint } from '@/domain';
import { BarChart } from '@/design-system/charts';
import { Button } from '@/design-system/primitives';
import { formatCost, formatCostTick, formatTokens } from '@/shared/lib/format';
import type { TightestLimit } from '../lib/summary';
import { heroNumber } from '../lib/styles';
import { HomeArea } from './HomeArea';
import { LimitRow } from './LimitRow';

export interface CostAreaProps {
  costUsd: number;
  tokens: number;
  week: UsagePoint[];
  limit?: TightestLimit;
  index: number;
}

/** Today's spend in one number, the week as small filled bars, and the limit closest to running out. */
export function CostArea({ costUsd, tokens, week, limit, index }: CostAreaProps) {
  const { t, i18n } = useTranslation('home');
  const locale = i18n.language;
  const cost = (value: number) => formatCost(value, locale);
  const weekTotal = week.reduce((sum, point) => sum + point.costUsd, 0);
  const day = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const fresh = costUsd === 0 && weekTotal === 0 && !limit;

  return (
    <HomeArea
      id="cost"
      title={t('cost.title')}
      to="/reports"
      linkLabel={t('cost.open')}
      index={index}
    >
      {fresh ? (
        <div className="flex flex-1 flex-col items-start justify-center gap-3">
          <p className="max-w-80 text-sm text-fg-secondary">{t('cost.empty')}</p>
          <Button asChild size="sm">
            <Link to="/providers">{t('cost.connect')}</Link>
          </Button>
        </div>
      ) : (
        <>
          <div className="flex items-end gap-6">
            <div className="flex shrink-0 flex-col gap-1">
              <p className="flex items-baseline gap-2">
                <span className={heroNumber}>{cost(costUsd)}</span>
                <span className="text-sm text-fg-secondary">{t('cost.today')}</span>
              </p>
              <p className="text-xs text-fg-muted tabular">
                {t('cost.tokens', { tokens: formatTokens(tokens, locale) })} ·{' '}
                {t('cost.weekTotal', { cost: cost(weekTotal) })}
              </p>
            </div>
            <div className="min-w-0 flex-1">
              <BarChart
                series={[
                  {
                    name: t('cost.week'),
                    values: week.map((point) => point.costUsd),
                    color: 'var(--fg-muted)',
                  },
                ]}
                labels={week.map((point) => day.format(new Date(point.date)))}
                height={76}
                yTicks={1}
                formatValue={cost}
                formatTick={(value) => formatCostTick(value, locale)}
                label={t('cost.chart')}
              />
            </div>
          </div>
          <div className="mt-auto border-t border-line pt-4">
            <LimitRow limit={limit} />
          </div>
        </>
      )}
    </HomeArea>
  );
}
