import { useTranslation } from 'react-i18next';
import type { UsageReport } from '@/domain';
import { chartSeries } from '@/design-system/tokens';
import { pointTokens, sparkValues } from '../lib/report-utils';
import { useFormatters } from '../lib/use-formatters';
import { StatCard } from './StatCard';

export interface StatRowProps {
  report: UsageReport;
  animationKey: string;
}

/** Total cost · Tokens · Requests · Cache hit rate. */
export function StatRow({ report, animationKey }: StatRowProps) {
  const { t } = useTranslation('reports');
  const f = useFormatters();
  const { totals, series } = report;
  const vsPrevious = t(`stats.vs.${report.range}`);

  return (
    <div className="grid grid-cols-2 gap-3 @4xl:grid-cols-4">
      <StatCard
        label={t('stats.cost')}
        value={totals.costUsd}
        format={f.cost}
        trend={totals.trend.costUsd}
        invertTrend
        hint={vsPrevious}
        spark={sparkValues(series, (p) => p.costUsd)}
        sparkColor={chartSeries[2]}
        animationKey={animationKey}
      />
      <StatCard
        label={t('stats.tokens')}
        value={totals.tokens}
        format={f.tokens}
        trend={totals.trend.tokens}
        hint={vsPrevious}
        spark={sparkValues(series, pointTokens)}
        sparkColor={chartSeries[0]}
        animationKey={animationKey}
      />
      <StatCard
        label={t('stats.requests')}
        value={totals.requests}
        format={f.count}
        trend={totals.trend.requests}
        hint={t('stats.activeAgents', { count: totals.activeAgents })}
        spark={sparkValues(series, (p) => p.requests)}
        sparkColor={chartSeries[3]}
        animationKey={animationKey}
      />
      <StatCard
        label={t('stats.cacheHit')}
        value={totals.cacheHitRate}
        format={f.percent}
        hint={t('stats.cacheHint')}
        spark={sparkValues(
          series,
          (p) => p.cachedTokens / Math.max(1, p.cachedTokens + p.inputTokens),
        )}
        sparkColor={chartSeries[1]}
        animationKey={animationKey}
      />
    </div>
  );
}
