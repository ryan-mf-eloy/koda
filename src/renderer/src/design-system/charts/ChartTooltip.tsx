import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

export interface ChartTooltipRow {
  name: string;
  value: string;
  color: string;
}

export interface ChartTooltipProps {
  title?: ReactNode;
  rows: ChartTooltipRow[];
  className?: string;
  style?: CSSProperties;
}

/** Floating card listing series values at the hovered point. */
export function ChartTooltip({ title, rows, className, style }: ChartTooltipProps) {
  return (
    <div
      className={cn(
        'pointer-events-none min-w-32 rounded-md bg-overlay px-2.5 py-2 text-xs shadow-md',
        className,
      )}
      style={style}
    >
      {title ? <div className="mb-1 font-medium text-fg">{title}</div> : null}
      <div className="flex flex-col gap-0.5">
        {rows.map((row) => (
          <div key={row.name} className="flex items-center gap-2">
            <span className="size-2 shrink-0 rounded-full" style={{ background: row.color }} />
            <span className="flex-1 truncate text-fg-secondary">{row.name}</span>
            <span className="font-medium text-fg tabular">{row.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
