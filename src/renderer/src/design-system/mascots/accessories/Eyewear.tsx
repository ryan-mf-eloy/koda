import {
  faceScale,
  fabricTones,
  glint,
  gold,
  goldDark,
  goldLight,
  ink,
  inkLight,
  type AccessoryProps,
} from './materials';

const LENS_R = 8.2;

/** Round wire frames around the eyes; the felt eyes stay visible through clear lenses. */
export function Glasses({ anchors, boost, simple }: AccessoryProps) {
  const { y, gap } = anchors.eyes;
  const lx = 50 - gap / 2 - 0.6;
  const rx = 50 + gap / 2 + 0.6;
  const temple = (side: -1 | 1) => {
    const edge = side < 0 ? anchors.sides.left + 1.5 : anchors.sides.right - 1.5;
    const start = side < 0 ? lx - LENS_R : rx + LENS_R;
    return `M${start} ${y - 1.5}L${edge} ${y - 3}`;
  };
  return (
    <g transform={faceScale(boost, y)} fill="none">
      <path d={temple(-1)} stroke={ink} strokeWidth={1.2} strokeLinecap="round" />
      <path d={temple(1)} stroke={ink} strokeWidth={1.2} strokeLinecap="round" />
      {[lx, rx].map((x) => (
        <g key={x}>
          <circle cx={x} cy={y} r={LENS_R} fill={glint} fillOpacity={0.1} />
          <circle cx={x} cy={y} r={LENS_R} stroke={ink} strokeWidth={simple ? 2 : 1.5} />
          {simple ? null : (
            <path
              d={`M${x - 5} ${y - 3.6}A6 6 0 0 1 ${x - 1.2} ${y - 6.1}`}
              stroke={glint}
              strokeOpacity={0.75}
              strokeWidth={1}
              strokeLinecap="round"
            />
          )}
        </g>
      ))}
      <path
        d={`M${lx + LENS_R - 0.4} ${y - 1.4}Q50 ${y - 4.4} ${rx - LENS_R + 0.4} ${y - 1.4}`}
        stroke={ink}
        strokeWidth={1.4}
      />
    </g>
  );
}

/** Dark, slightly see-through lenses: the eyes still move faintly behind them. */
export function Sunglasses({ anchors, boost, id, simple }: AccessoryProps) {
  const { y, gap } = anchors.eyes;
  const g = `${id}-shades`;
  const w = 16.5;
  const h = 12;
  const lx = 50 - gap / 2 - 1.2;
  const rx = 50 + gap / 2 + 1.2;
  const lens = (cx: number) =>
    `M${cx - w / 2} ${y - h / 2 + 1}Q${cx - w / 2} ${y - h / 2} ${cx - w / 2 + 2} ${y - h / 2}L${cx + w / 2 - 2} ${y - h / 2}Q${cx + w / 2} ${y - h / 2} ${cx + w / 2} ${y - h / 2 + 2}Q${cx + w / 2 - 1} ${y + h / 2} ${cx} ${y + h / 2}Q${cx - w / 2 + 0.6} ${y + h / 2} ${cx - w / 2} ${y - h / 2 + 1}Z`;
  return (
    <g transform={faceScale(boost, y)}>
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="0.3" y2="1">
          <stop offset="0" stopColor={inkLight} />
          <stop offset="1" stopColor={ink} />
        </linearGradient>
      </defs>
      <path
        d={`M${lx - w / 2} ${y - 4}L${anchors.sides.left + 1.5} ${y - 5}M${rx + w / 2} ${y - 4}L${anchors.sides.right - 1.5} ${y - 5}`}
        stroke={ink}
        strokeWidth={1.4}
        strokeLinecap="round"
      />
      {[lx, rx].map((cx) => (
        <g key={cx}>
          <path d={lens(cx)} fill={`url(#${g})`} opacity={0.9} />
          <path d={lens(cx)} fill="none" stroke={ink} strokeWidth={1.3} />
          {simple ? null : (
            <path
              d={`M${cx - 4.6} ${y + 2.6}L${cx + 1.4} ${y - 4.4}M${cx - 1.4} ${y + 3.6}L${cx + 3.6} ${y - 2.2}`}
              stroke={glint}
              strokeOpacity={0.38}
              strokeWidth={1.1}
              strokeLinecap="round"
            />
          )}
        </g>
      ))}
      <path
        d={`M${lx + w / 2} ${y - 3.4}Q50 ${y - 5.6} ${rx - w / 2} ${y - 3.4}`}
        stroke={ink}
        strokeWidth={1.8}
        fill="none"
      />
    </g>
  );
}

/** A gold monocle on the right eye with its chain falling to the side. */
export function Monocle({ anchors, boost, simple }: AccessoryProps) {
  const { y, gap } = anchors.eyes;
  const x = 50 + gap / 2 + 0.6;
  const r = 8.6;
  return (
    <g transform={faceScale(boost, y)} fill="none">
      <path
        d={`M${x + r * 0.6} ${y + r * 0.8}C${x + 6} ${y + 14} ${x + 2} ${y + 18} ${x + 10} ${y + 24}`}
        stroke={goldDark}
        strokeWidth={0.9}
        strokeDasharray={simple ? undefined : '1.2 0.9'}
        strokeLinecap="round"
      />
      <circle cx={x} cy={y} r={r} fill={glint} fillOpacity={0.12} />
      <circle cx={x} cy={y} r={r} stroke={goldDark} strokeWidth={2.4} />
      <circle cx={x} cy={y} r={r} stroke={gold} strokeWidth={1.4} />
      {simple ? null : (
        <path
          d={`M${x - 5.6} ${y - 3}A6.4 6.4 0 0 1 ${x - 2} ${y - 6.4}`}
          stroke={goldLight}
          strokeWidth={0.9}
          strokeLinecap="round"
        />
      )}
    </g>
  );
}

/** Over-ear headphones: a band over the top and padded cups on both sides. */
export function Headphones({ anchors, fabric, id, simple }: AccessoryProps) {
  const tone = fabricTones(fabric);
  const g = `${id}-cups`;
  const { left, right, y } = anchors.sides;
  const top = anchors.top - 3.5;
  const cup = (x: number, side: -1 | 1) => (
    <g key={side}>
      <rect x={x - 4.5} y={y - 8.5} width={9} height={17} rx={4.5} fill={`url(#${g})`} />
      <rect
        x={x - 4.5 + (side < 0 ? 5.6 : 0)}
        y={y - 7}
        width={3.4}
        height={14}
        rx={1.7}
        fill={tone.mid}
      />
      {simple ? null : (
        <rect x={x - 2.6} y={y - 6.6} width={1.3} height={6} rx={0.65} fill={glint} opacity={0.3} />
      )}
    </g>
  );
  return (
    <g>
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={inkLight} />
          <stop offset="1" stopColor={ink} />
        </linearGradient>
      </defs>
      <path
        d={`M${left + 1} ${y - 6}C${left - 2} ${top + 8} ${36} ${top} 50 ${top}C${64} ${top} ${right + 2} ${top + 8} ${right - 1} ${y - 6}`}
        fill="none"
        stroke={ink}
        strokeWidth={3.4}
        strokeLinecap="round"
      />
      {simple ? null : (
        <path
          d={`M${left + 4} ${top + 12}C${40} ${top + 1.2} ${60} ${top + 1.2} ${right - 4} ${top + 12}`}
          fill="none"
          stroke={tone.light}
          strokeOpacity={0.55}
          strokeWidth={1}
          strokeLinecap="round"
        />
      )}
      {cup(left - 1, -1)}
      {cup(right + 1, 1)}
    </g>
  );
}
