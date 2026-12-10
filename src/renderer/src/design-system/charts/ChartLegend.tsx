import { cn } from '@/shared/lib/cn';
import { seriesColor } from './colors';

export interface ChartLegendItem {
  name: string;
  color?: string;
  /** Optional trailing value, e.g. a total. */
  value?: string;
}

export interface ChartLegendProps {
  items: ChartLegendItem[];
  /** Match a chart drawn with `monochrome`. */
  monochrome?: boolean;
  className?: string;
}

/** Key for a chart: a swatch and name per series. */
export function ChartLegend({ items, monochrome, className }: ChartLegendProps) {
  return (
    <ul className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 text-xs', className)}>
      {items.map((item, index) => (
        <li key={item.name} className="flex items-center gap-1.5">
          <span
            className="size-2 rounded-full"
            style={{ background: seriesColor({ ...item, values: [] }, index, monochrome) }}
          />
          <span className="text-fg-secondary">{item.name}</span>
          {item.value ? <span className="font-medium text-fg tabular">{item.value}</span> : null}
        </li>
      ))}
    </ul>
  );
}
