import { useTranslation } from 'react-i18next';
import type { UsageBreakdownRow } from '@/domain';
import { DonutChart, seriesColor } from '@/design-system/charts';
import { Card, CardBody, CardHeader, CardTitle } from '@/design-system/primitives';
import { useFormatters } from '../lib/use-formatters';
import { ShareBar } from '../components/ShareBar';

export interface CostByModelCardProps {
  rows: UsageBreakdownRow[];
  total: number;
  animationKey: string;
}

const SHOWN = 5;

/** Donut of cost per model with the total in the middle, plus legend rows with share bars. */
export function CostByModelCard({ rows, total, animationKey }: CostByModelCardProps) {
  const { t } = useTranslation('reports');
  const f = useFormatters();
  const top = rows.slice(0, SHOWN);
  const rest = rows.slice(SHOWN);
  const items = rest.length
    ? [
        ...top,
        {
          id: 'other',
          label: t('models.other', { count: rest.length }),
          costUsd: rest.reduce((s, r) => s + r.costUsd, 0),
          share: rest.reduce((s, r) => s + r.share, 0),
        },
      ]
    : top;
  const colored = items.map((item, i) => ({
    ...item,
    color: seriesColor({ name: item.label, values: [] }, i),
  }));

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('overview.costByModel')}</CardTitle>
      </CardHeader>
      <CardBody className="flex items-center gap-6">
        <DonutChart
          key={animationKey}
          segments={colored.map((item) => ({
            label: item.label,
            value: item.costUsd,
            color: item.color,
          }))}
          size={148}
          thickness={14}
          formatValue={f.cost}
          label={t('overview.costByModel')}
          center={
            <>
              <span className="text-lg font-semibold text-fg tabular">{f.cost(total)}</span>
              <span className="text-xs text-fg-muted">{t('overview.total')}</span>
            </>
          }
        />
        <ul className="flex min-w-0 flex-1 flex-col gap-2.5">
          {colored.map((item) => (
            <li
              key={item.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1"
            >
              <span className="flex min-w-0 items-center gap-2 text-sm">
                <span className="size-2 shrink-0 rounded-full" style={{ background: item.color }} />
                <span className="truncate text-fg-secondary">{item.label}</span>
              </span>
              <span className="text-right font-mono text-xs text-fg tabular">
                {f.cost(item.costUsd)}
              </span>
              <ShareBar key={animationKey} value={item.share} color={item.color} className="h-1" />
              <span className="w-9 text-right text-xs text-fg-muted tabular">
                {f.percent(item.share)}
              </span>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
