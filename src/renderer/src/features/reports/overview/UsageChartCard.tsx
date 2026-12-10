import { useTranslation } from 'react-i18next';
import type { UsageReport } from '@/domain';
import { AreaChart, ChartLegend, type ChartSeries } from '@/design-system/charts';
import { chartSeries } from '@/design-system/tokens';
import {
  Card,
  CardBody,
  CardDescription,
  CardHeader,
  CardTitle,
  SegmentedControl,
} from '@/design-system/primitives';
import { pointLabel, type UsageMetric } from '../lib/report-utils';
import { useReportsStore } from '../lib/reports-store';
import { useFormatters } from '../lib/use-formatters';

export interface UsageChartCardProps {
  report: UsageReport;
  animationKey: string;
}

const METRICS: UsageMetric[] = ['tokens', 'cost', 'requests'];

/** The main chart: stacked token kinds, or cost / requests, over the selected range. */
export function UsageChartCard({ report, animationKey }: UsageChartCardProps) {
  const { t } = useTranslation('reports');
  const f = useFormatters();
  const metric = useReportsStore((s) => s.metric);
  const setMetric = useReportsStore((s) => s.setMetric);
  const labels = report.series.map((p) => pointLabel(p.date, report.range, f.locale));

  const series: ChartSeries[] =
    metric === 'tokens'
      ? [
          {
            name: t('usage.input'),
            values: report.series.map((p) => p.inputTokens),
            color: chartSeries[0],
          },
          {
            name: t('usage.cached'),
            values: report.series.map((p) => p.cachedTokens),
            color: chartSeries[5],
          },
          {
            name: t('usage.output'),
            values: report.series.map((p) => p.outputTokens),
            color: chartSeries[3],
          },
        ]
      : metric === 'cost'
        ? [
            {
              name: t('usage.cost'),
              values: report.series.map((p) => p.costUsd),
              color: chartSeries[2],
            },
          ]
        : [
            {
              name: t('usage.requests'),
              values: report.series.map((p) => p.requests),
              color: chartSeries[1],
            },
          ];

  const format = metric === 'cost' ? f.cost : metric === 'tokens' ? f.tokens : f.count;
  const total = series.reduce((sum, s) => sum + s.values.reduce((a, b) => a + b, 0), 0);

  return (
    <Card>
      <CardHeader className="items-center">
        <div className="min-w-0">
          <CardTitle>{t('usage.title')}</CardTitle>
          <CardDescription className="tabular">
            {t(`usage.total.${metric}`, { value: format(total) })}
          </CardDescription>
        </div>
        <div className="flex items-center gap-4">
          <ChartLegend
            items={series.map((s) => ({ name: s.name, color: s.color }))}
            className="hidden lg:flex"
          />
          <SegmentedControl<UsageMetric>
            size="sm"
            value={metric}
            onValueChange={setMetric}
            options={METRICS.map((value) => ({ value, label: t(`usage.metric.${value}`) }))}
            aria-label={t('usage.metric.label')}
          />
        </div>
      </CardHeader>
      <CardBody>
        <AreaChart
          key={`${animationKey}-${metric}`}
          series={series}
          labels={labels}
          height={280}
          stacked
          formatValue={format}
          formatTick={metric === 'cost' ? f.costTick : undefined}
          label={t('usage.title')}
        />
      </CardBody>
    </Card>
  );
}
