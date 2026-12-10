import { fabricTones, glint, place, type AccessoryProps } from './materials';

const WING = 'M-1.5 -1.6C-6 -5.8 -11 -6.6 -12.2 -4.8C-13.4 -2.4 -13.4 2.4 -12.2 4.8C-11 6.6 -6 5.8 -1.5 1.6Z';

/** A bow tie with folded wings, sitting low on the body. */
export function BowTie({ anchors, fabric, id, simple }: AccessoryProps) {
  const tone = fabricTones(fabric);
  const g = `${id}-bow`;
  return (
    <g transform={place(50, anchors.neck.y - 2, 0.95)}>
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={tone.light} />
          <stop offset="1" stopColor={tone.dark} />
        </linearGradient>
      </defs>
      <path d={WING} fill={`url(#${g})`} />
      <path d={WING} fill={`url(#${g})`} transform="scale(-1 1)" />
      {simple ? null : (
        <path
          d="M-4 -1.6C-6.6 -2.4 -8.6 -2.6 -10.4 -2M-4 1.6C-6.6 2.4 -8.6 2.6 -10.4 2M4 -1.6C6.6 -2.4 8.6 -2.6 10.4 -2M4 1.6C6.6 2.4 8.6 2.6 10.4 2"
          stroke={tone.dark}
          strokeOpacity={0.6}
          strokeWidth={0.7}
          fill="none"
          strokeLinecap="round"
        />
      )}
      <rect x={-2.8} y={-3.2} width={5.6} height={6.4} rx={1.8} fill={tone.mid} />
      {simple ? null : (
        <rect x={-1.8} y={-2.4} width={1.6} height={2.4} rx={0.8} fill={glint} opacity={0.35} />
      )}
    </g>
  );
}

/** A knitted scarf wrapped across the lower body, one tail hanging down the side. */
export function Scarf({ anchors, fabric, id, simple }: AccessoryProps) {
  const tone = fabricTones(fabric);
  const g = `${id}-scarf`;
  const { y, left, right } = anchors.neck;
  const l = left - 0.5;
  const r = right + 0.5;
  const sag = 3.2;
  const band = `M${l} ${y - 4}Q50 ${y - 4 + sag * 2} ${r} ${y - 4}L${r} ${y + 4}Q50 ${y + 4 + sag * 2} ${l} ${y + 4}Z`;
  const tail = right - 12;
  return (
    <g>
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={tone.light} />
          <stop offset="1" stopColor={tone.mid} />
        </linearGradient>
      </defs>
      <path d={band} fill={`url(#${g})`} />
      {simple
        ? null
        : [0.22, 0.42, 0.62, 0.82].map((t) => {
            const x = l + (r - l) * t;
            const dip = sag * 2 * (1 - (2 * t - 1) ** 2) * 0.5;
            return (
              <path
                key={t}
                d={`M${x} ${y - 3 + dip}L${x + 1.4} ${y + 3 + dip}`}
                stroke={tone.dark}
                strokeOpacity={0.35}
                strokeWidth={0.8}
                strokeLinecap="round"
              />
            );
          })}
      <g transform={place(tail, y + 2, 1, -8)}>
        <path d="M-4 0L4 0L4.6 13L-3.4 13.8Z" fill={tone.mid} />
        <path d="M-3.8 4.2L4.2 4.2M-3.6 8.4L4.4 8.4" stroke={tone.light} strokeWidth={1.4} />
        {simple ? null : (
          <path
            d="M-2.8 13.6L-3 16M-0.6 13.5L-0.8 16M1.6 13.3L1.6 15.8M3.8 13.1L4 15.6"
            stroke={tone.dark}
            strokeWidth={0.9}
            strokeLinecap="round"
          />
        )}
      </g>
      <ellipse cx={tail} cy={y + 2.6} rx={4.6} ry={3.6} fill={tone.dark} />
      <ellipse cx={tail - 0.6} cy={y + 1.8} rx={3.4} ry={2.4} fill={tone.mid} />
    </g>
  );
}
