import { cn } from '@/shared/lib/cn';
import { formatPercent } from '@/shared/lib/format';

export interface TrendTextProps {
  /** Relative change, e.g. 0.12 = +12%. */
  value: number;
  /** A rise is bad (cost). */
  invert?: boolean;
  className?: string;
}

/** Compact signed percentage for table cells, colored only when it moved. */
export function TrendText({ value, invert = false, className }: TrendTextProps) {
  const rounded = Math.round(value * 100);
  const good = invert ? rounded < 0 : rounded > 0;
  return (
    <span
      className={cn(
        'font-mono text-xs tabular',
        rounded === 0 ? 'text-fg-muted' : good ? 'text-success' : 'text-danger',
        className,
      )}
    >
      {rounded > 0 ? '+' : rounded < 0 ? '−' : ''}
      {formatPercent(Math.abs(value))}
    </span>
  );
}
