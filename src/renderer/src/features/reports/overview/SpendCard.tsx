import { useTranslation } from 'react-i18next';
import type { UsageReport } from '@/domain';
import { ProviderIcon } from '@/design-system/brands';
import { BarChart, ChartLegend, type ChartSeries } from '@/design-system/charts';
import { AnimatedNumber, Card, CardBody, CardTitle } from '@/design-system/primitives';
import { pointLabel } from '../lib/report-utils';
import { providerColors } from '../lib/provider-colors';
import { useFormatters } from '../lib/use-formatters';

export interface SpendCardProps {
  report: UsageReport;
  animationKey: string;
}

/**
 * Where the money went: the total and each provider's share on the left, the daily cost
 * stacked by provider (brand colours) on the right.
 */
export function SpendCard({ report, animationKey }: SpendCardProps) {
  const { t } = useTranslation('reports');
  const f = useFormatters();
  const rows = report.byProvider;
  const colors = providerColors(rows);
  const labels = report.series.map((p) => pointLabel(p.date, report.range, f.locale));
  // Largest provider at the bottom of each column.
  const series: ChartSeries[] = rows.map((row) => ({
    name: row.label,
    values: report.series.map((p) => p.costByProvider[row.id] ?? 0),
    color: colors.get(row.id),
  }));

  return (
    <Card>
      <CardBody className="grid gap-8 p-5 @2xl:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <div className="flex flex-col gap-1">
            <span className="text-sm text-fg-secondary">{t('stats.cost')}</span>
            <AnimatedNumber
              value={report.totals.costUsd}
              format={f.cost}
              className="text-3xl font-semibold text-fg"
            />
            <span className="text-xs text-fg-muted tabular">
              {t('spend.meta', {
                sessions: report.sessions.length,
                cache: f.percent(report.totals.cacheHitRate),
              })}
            </span>
          </div>
          <ChartLegend
            layout="list"
            items={rows.map((row) => ({
              name: row.label,
              color: colors.get(row.id),
              icon: <ProviderIcon brand={row.brand} size={16} label={null} />,
              value: f.cost(row.costUsd),
              share: t('spend.share', { share: f.percent(row.share) }),
              detail: t('spend.tokens', { tokens: f.tokens(row.tokens) }),
            }))}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <CardTitle>{t('spend.daily')}</CardTitle>
          <BarChart
            key={animationKey}
            stacked
            series={series}
            labels={labels}
            height={300}
            formatValue={f.cost}
            formatTick={f.costTick}
            totalLabel={t('spend.total')}
            label={t('spend.daily')}
          />
        </div>
      </CardBody>
    </Card>
  );
}
