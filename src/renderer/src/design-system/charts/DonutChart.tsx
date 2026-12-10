import { useState, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { useReducedMotion } from '@/shared/preferences';
import { defaultFormat, seriesColor } from './colors';
import { arcPath } from './scale';
import './charts.css';

export interface DonutSegment {
  label: string;
  value: number;
  color?: string;
}

export interface DonutChartProps {
  segments: DonutSegment[];
  /** Diameter in px. */
  size?: number;
  /** Ring thickness in px. */
  thickness?: number;
  /** Content in the hole; replaced by the hovered segment while hovering. */
  center?: ReactNode;
  formatValue?: (value: number) => string;
  label?: string;
  className?: string;
}

const GAP = 3;

/** Share of a whole as a ring of rounded segments with gaps between them. */
export function DonutChart({
  segments,
  size = 160,
  thickness = 14,
  center,
  formatValue = defaultFormat,
  label,
  className,
}: DonutChartProps) {
  const reduced = useReducedMotion();
  const [hovered, setHovered] = useState<number | null>(null);
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const radius = (size - thickness) / 2;
  const c = size / 2;
  // Round caps poke out by half the thickness; trim each end by that plus half the gap.
  const trim = (thickness / 2 + GAP / 2) / radius;

  const sweeps = segments.map((s) =>
    total > 0 ? (Math.max(0, s.value) / total) * Math.PI * 2 : 0,
  );
  const arcs = segments.map((segment, index) => {
    const sweep = sweeps[index]!;
    const start = sweeps.slice(0, index).reduce((sum, value) => sum + value, 0);
    const full = segments.filter((s) => s.value > 0).length === 1 && sweep > 0;
    const color = seriesColor({ name: segment.label, values: [], color: segment.color }, index);
    if (full) return { start, end: start + Math.PI * 2 - 0.0001, color, round: false, index };
    const room = sweep - trim * 2;
    if (room > 0)
      return { start: start + trim, end: start + sweep - trim, color, round: true, index };
    const mid = start + sweep / 2;
    const half = Math.max(0.002, sweep / 2 - GAP / 2 / radius);
    return { start: mid - half, end: mid + half, color, round: false, index };
  });

  const active = hovered === null ? null : segments[hovered];

  return (
    <div
      className={cn('relative inline-flex shrink-0', className)}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        role={label ? 'img' : undefined}
        aria-label={label}
        aria-hidden={label ? undefined : true}
        className="block"
      >
        <circle
          cx={c}
          cy={c}
          r={radius}
          fill="none"
          stroke="var(--line)"
          strokeWidth={thickness}
          opacity={total > 0 ? 0 : 1}
        />
        {arcs.map((arc) =>
          arc.end > arc.start ? (
            <path
              key={arc.index}
              d={
                arc.end - arc.start >= Math.PI * 2 - 0.001
                  ? `M${c} ${c - radius}a${radius} ${radius} 0 1 1 0 ${radius * 2}a${radius} ${radius} 0 1 1 0 ${-radius * 2}`
                  : arcPath(c, c, radius, arc.start, arc.end)
              }
              fill="none"
              stroke={arc.color}
              strokeWidth={thickness}
              strokeLinecap={arc.round ? 'round' : 'butt'}
              pathLength={1}
              className={reduced ? undefined : 'kc-draw'}
              style={{
                animationDelay: reduced ? undefined : `${arc.index * 60}ms`,
                opacity: hovered === null || hovered === arc.index ? 1 : 0.4,
                transition: 'opacity var(--duration-fast) var(--ease-out)',
              }}
              onPointerEnter={() => setHovered(arc.index)}
              onPointerLeave={() => setHovered(null)}
            >
              <title>{`${segments[arc.index]!.label}: ${formatValue(segments[arc.index]!.value)}`}</title>
            </path>
          ) : null,
        )}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        {active ? (
          <>
            <span className="text-lg font-semibold text-fg tabular">
              {formatValue(active.value)}
            </span>
            <span className="max-w-[70%] truncate text-xs text-fg-muted">{active.label}</span>
          </>
        ) : (
          center
        )}
      </div>
    </div>
  );
}
