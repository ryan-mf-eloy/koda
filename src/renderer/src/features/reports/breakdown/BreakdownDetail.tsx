import { useTranslation } from 'react-i18next';
import type { Agent, UsageBreakdownRow, UsageReport } from '@/domain';
import { AreaChart } from '@/design-system/charts';
import { AgentAvatar, mascotHueColor } from '@/design-system/mascots';
import { AnimatedNumber, Card, CardBody, SegmentedControl } from '@/design-system/primitives';
import { chartSeries } from '@/design-system/tokens';
import { cn } from '@/shared/lib/cn';
import { pointLabel, rowSeries, type UsageMetric } from '../lib/report-utils';
import { useReportsStore } from '../lib/reports-store';
import { useFormatters } from '../lib/use-formatters';

export interface BreakdownDetailProps {
  kind: 'models' | 'agents';
  report: UsageReport;
  row: UsageBreakdownRow;
  agent?: Agent;
}

const METRICS: UsageMetric[] = ['tokens', 'cost', 'requests'];

/** Chart of the selected model or agent over the range, with its headline numbers. */
export function BreakdownDetail({ kind, report, row, agent }: BreakdownDetailProps) {
  const { t } = useTranslation('reports');
  const f = useFormatters();
  const metric = useReportsStore((s) => s.metric);
  const setMetric = useReportsStore((s) => s.setMetric);
  const format = metric === 'cost' ? f.cost : metric === 'tokens' ? f.tokens : f.count;
  const color = agent ? mascotHueColor(agent.mascot.hue, { l: 0.72, c: 0.13 }) : chartSeries[0];

  const figures = [
    { label: t('table.cost'), value: row.costUsd, format: f.cost },
    { label: t('table.tokens'), value: row.tokens, format: f.tokens },
    { label: t('table.requests'), value: row.requests, format: f.count },
    { label: t('table.share'), value: row.share, format: f.percent },
  ];

  return (
    <Card>
      <CardBody className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {agent ? <AgentAvatar agent={agent} size="md" showStatus={false} label={null} /> : null}
            <div className="min-w-0">
              <div className="truncate text-base font-medium text-fg">{row.label}</div>
              <div
                className={cn('truncate text-xs text-fg-muted', kind === 'models' && 'font-mono')}
              >
                {row.sublabel}
              </div>
            </div>
          </div>
          <dl className="flex flex-1 flex-wrap gap-x-8 gap-y-2">
            {figures.map((figure) => (
              <div key={figure.label} className="flex flex-col">
                <dt className="text-xs text-fg-muted">{figure.label}</dt>
                <dd className="text-lg font-semibold text-fg">
                  <AnimatedNumber value={figure.value} format={figure.format} />
                </dd>
              </div>
            ))}
          </dl>
          <SegmentedControl<UsageMetric>
            size="sm"
            value={metric}
            onValueChange={setMetric}
            options={METRICS.map((value) => ({ value, label: t(`usage.metric.${value}`) }))}
            aria-label={t('usage.metric.label')}
          />
        </div>
        <AreaChart
          key={`${row.id}-${report.range}-${metric}`}
          series={[{ name: row.label, values: rowSeries(report, row, metric), color }]}
          labels={report.series.map((p) => pointLabel(p.date, report.range, f.locale))}
          height={200}
          stacked
          formatValue={format}
          formatTick={metric === 'cost' ? f.costTick : undefined}
          label={t('detail.chartLabel', { name: row.label })}
        />
      </CardBody>
    </Card>
  );
}
