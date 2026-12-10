import { ChartColumn, ChartLine, ChartPie, ChartArea } from 'lucide-react';
import {
  AreaChart,
  BarChart,
  ChartLegend,
  DonutChart,
  LineChart,
  seriesColor,
} from '@/design-system/charts';
import { BlockCard, BlockCardHeader } from '../BlockCard';
import type { BlockOf } from '../types';

const icons = { line: ChartLine, bar: ChartColumn, area: ChartArea, donut: ChartPie } as const;

export interface ChartBlockProps {
  block: BlockOf<'chart'>;
}

/** Title, legend and a design-system chart. Donuts use the first series against the labels. */
export function ChartBlock({ block }: ChartBlockProps) {
  const Icon = icons[block.chart];
  const format = (value: number) =>
    `${Number.isInteger(value) ? value : value.toFixed(1)}${block.unit ?? ''}`;
  const shared = {
    series: block.series,
    labels: block.labels,
    formatValue: format,
    label: block.title,
    height: 200,
  };
  const segments =
    block.series[0]?.values.map((value, index) => ({
      label: block.labels[index] ?? '',
      value,
      color: seriesColor({ name: block.labels[index] ?? '', values: [] }, index),
    })) ?? [];

  return (
    <BlockCard>
      <BlockCardHeader icon={<Icon strokeWidth={1.75} />} title={block.title} />
      <div className="flex flex-col gap-3 p-4">
        {block.chart === 'donut' ? (
          <div className="flex items-center gap-6">
            <DonutChart segments={segments} formatValue={format} label={block.title} size={140} />
            <ChartLegend
              className="flex-col items-start"
              items={segments.map((segment) => ({
                name: segment.label,
                color: segment.color,
                value: format(segment.value),
              }))}
            />
          </div>
        ) : (
          <>
            <ChartLegend items={block.series} />
            {block.chart === 'line' ? <LineChart {...shared} /> : null}
            {block.chart === 'bar' ? <BarChart {...shared} /> : null}
            {block.chart === 'area' ? <AreaChart {...shared} /> : null}
          </>
        )}
      </div>
    </BlockCard>
  );
}
