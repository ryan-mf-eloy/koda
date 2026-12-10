import { useTranslation } from 'react-i18next';
import type { UsageBreakdownRow } from '@/domain';
import { ModelIcon } from '@/design-system/brands';
import { ChartLegend, DonutChart, seriesColor } from '@/design-system/charts';
import { Card, CardBody, CardHeader, CardTitle } from '@/design-system/primitives';
import { useFormatters } from '../lib/use-formatters';

export interface CostByModelCardProps {
  rows: UsageBreakdownRow[];
  total: number;
  animationKey: string;
}

const SHOWN = 5;

/** A thick donut of cost per model with the total in the middle, and a list legend beside it. */
export function CostByModelCard({ rows, total, animationKey }: CostByModelCardProps) {
  const { t } = useTranslation('reports');
  const f = useFormatters();
  const top = rows.slice(0, SHOWN);
  const rest = rows.slice(SHOWN);
  const items: (Pick<UsageBreakdownRow, 'id' | 'label' | 'costUsd' | 'share'> & {
    model?: string;
  })[] = [
    ...top.map((row) => ({ ...row, model: row.id })),
    ...(rest.length
      ? [
          {
            id: 'other',
            label: t('models.other', { count: rest.length }),
            costUsd: rest.reduce((s, r) => s + r.costUsd, 0),
            share: rest.reduce((s, r) => s + r.share, 0),
          },
        ]
      : []),
  ];
  const colored = items.map((item, i) => ({
    ...item,
    color: seriesColor({ name: item.label, values: [] }, i),
  }));

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('overview.costByModel')}</CardTitle>
      </CardHeader>
      <CardBody className="flex flex-wrap items-center gap-6">
        <DonutChart
          key={animationKey}
          segments={colored.map((item) => ({
            label: item.label,
            value: item.costUsd,
            color: item.color,
          }))}
          size={156}
          formatValue={f.cost}
          label={t('overview.costByModel')}
          center={
            <>
              <span className="text-lg font-semibold text-fg tabular">{f.cost(total)}</span>
              <span className="text-xs text-fg-muted">{t('overview.total')}</span>
            </>
          }
        />
        <ChartLegend
          layout="list"
          className="min-w-48 flex-1"
          items={colored.map((item) => ({
            name: item.label,
            color: item.color,
            icon: item.model ? (
              <ModelIcon model={item.model} size={14} label={null} color />
            ) : undefined,
            value: f.cost(item.costUsd),
            share: f.percent(item.share),
          }))}
        />
      </CardBody>
    </Card>
  );
}
