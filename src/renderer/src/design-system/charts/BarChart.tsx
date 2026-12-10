import { useReducedMotion } from '@/shared/preferences';
import { CartesianFrame } from './CartesianFrame';
import { defaultFormat, seriesColor } from './colors';
import type { CartesianChartProps } from './types';

export interface BarChartProps extends CartesianChartProps {
  /** Stack series on top of each other instead of side by side. */
  stacked?: boolean;
}

/** Rectangle with only the top corners rounded. */
function barPath(x: number, y: number, w: number, h: number, r: number): string {
  if (h <= 0 || w <= 0) return '';
  const radius = Math.min(r, w / 2, h);
  return `M${x} ${y + h}V${y + radius}Q${x} ${y} ${x + radius} ${y}H${x + w - radius}Q${x + w} ${y} ${x + w} ${y + radius}V${y + h}Z`;
}

/** Grouped or stacked bars. Bars grow from the baseline on mount; hovering a column highlights it. */
export function BarChart({
  series,
  labels,
  height = 200,
  formatValue = defaultFormat,
  yTicks = 4,
  monochrome,
  stacked,
  label,
  className,
}: BarChartProps) {
  const reduced = useReducedMotion();
  const colors = series.map((s, i) => seriesColor(s, i, monochrome));
  const totals = labels.map((_, i) =>
    series.reduce((sum, s) => sum + Math.max(0, s.values[i] ?? 0), 0),
  );
  const max = stacked ? Math.max(0, ...totals) : Math.max(0, ...series.flatMap((s) => s.values));

  return (
    <CartesianFrame
      labels={labels}
      extent={[0, max]}
      height={height}
      yTicks={yTicks}
      formatValue={formatValue}
      mode="band"
      label={label}
      className={className}
      tooltipRows={(i) => [
        ...series.map((s, k) => ({
          name: s.name,
          value: formatValue(s.values[i] ?? 0),
          color: colors[k]!,
        })),
      ]}
      renderHover={(layout, i) => (
        <rect
          x={layout.x(i) - layout.band / 2 + 2}
          y={layout.plot.top}
          width={Math.max(0, layout.band - 4)}
          height={layout.plot.bottom - layout.plot.top}
          rx={6}
          fill="var(--bg-hover)"
        />
      )}
    >
      {(layout, hovered) => {
        const inner = Math.min(layout.band * 0.64, stacked ? 28 : 18 * series.length + 4);
        const gap = series.length > 1 && !stacked ? 2 : 0;
        const barWidth = stacked ? inner : (inner - gap * (series.length - 1)) / series.length;
        return labels.map((_, i) => {
          const start = layout.x(i) - inner / 2;
          let stackTop = 0;
          const top = series.findLastIndex((s) => (s.values[i] ?? 0) > 0);
          return (
            <g
              key={i}
              opacity={hovered === null || hovered === i ? 1 : 0.5}
              style={{ transition: 'opacity var(--duration-fast) var(--ease-out)' }}
            >
              {series.map((s, k) => {
                const value = Math.max(0, s.values[i] ?? 0);
                const y0 = stacked ? stackTop : 0;
                const y1 = y0 + value;
                if (stacked) stackTop = y1;
                const yTop = layout.y(y1);
                const yBottom = layout.y(y0);
                const x = stacked ? start : start + k * (barWidth + gap);
                const radius = stacked && k !== top ? 0 : 3;
                return (
                  <path
                    key={s.name}
                    d={barPath(
                      x,
                      yTop,
                      barWidth,
                      yBottom - yTop - (stacked && k > 0 ? 1 : 0),
                      radius,
                    )}
                    fill={colors[k]}
                    className={reduced ? undefined : 'kc-grow'}
                    style={reduced ? undefined : { animationDelay: `${Math.min(i, 12) * 18}ms` }}
                  />
                );
              })}
            </g>
          );
        });
      }}
    </CartesianFrame>
  );
}
