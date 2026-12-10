import {
  fabricTones,
  glint,
  gold,
  goldDark,
  goldLight,
  ink,
  inkLight,
  place,
  type AccessoryProps,
} from './materials';

/** Hats are drawn for a 40-unit-wide head with the brim centre at the origin. */
const headScale = ({ anchors }: AccessoryProps) => anchors.head.width / 30;

export function Cap(props: AccessoryProps) {
  const { anchors, fabric, id, simple } = props;
  const tone = fabricTones(fabric);
  const g = `${id}-cap`;
  return (
    <g transform={place(50, anchors.head.y, headScale(props), -4)}>
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor={tone.light} />
          <stop offset="1" stopColor={tone.dark} />
        </linearGradient>
      </defs>
      {/* Visor, peeking out to the side. */}
      <path d="M2 -1.5C12 -4.5 25 -4 32 0.5C30.5 4 22 5.2 8 3.4Z" fill={tone.dark} />
      <path d="M8 -2C17 -3.6 26 -2.8 31 0.4" stroke={tone.mid} strokeWidth={1} fill="none" />
      <path d="M-20 1C-20.5 -12 -11 -19.5 0 -19.5C11 -19.5 20.5 -12 20 1C8 -1.6 -8 -1.6 -20 1Z" fill={`url(#${g})`} />
      {simple ? null : (
        <>
          <path d="M0 -19.3C-3 -12 -3.4 -6 -2.6 -0.8" stroke={tone.dark} strokeOpacity={0.5} strokeWidth={0.8} fill="none" />
          <path d="M-10 -15.5C-12.5 -10 -13 -5 -12.5 -0.2" stroke={tone.dark} strokeOpacity={0.3} strokeWidth={0.7} fill="none" />
          <path d="M-14 -12C-11 -16 -6 -18 -2 -18.4" stroke={glint} strokeOpacity={0.45} strokeWidth={1.4} strokeLinecap="round" fill="none" />
          <path d="M-20 1C-8 -1.6 8 -1.6 20 1" stroke={tone.dark} strokeWidth={1.6} fill="none" />
        </>
      )}
      <ellipse cx={0} cy={-19.4} rx={2.4} ry={1.3} fill={tone.dark} />
    </g>
  );
}

export function Beanie(props: AccessoryProps) {
  const { anchors, fabric, id, simple } = props;
  const tone = fabricTones(fabric);
  const g = `${id}-beanie`;
  const ribs = Array.from({ length: 11 }, (_, i) => -18 + i * 3.6);
  return (
    <g transform={place(50, anchors.head.y + 4, headScale(props))}>
      <defs>
        <radialGradient id={g} cx="0.35" cy="0.2" r="0.9">
          <stop offset="0" stopColor={tone.light} />
          <stop offset="1" stopColor={tone.dark} />
        </radialGradient>
      </defs>
      <path d="M-19 -2C-19 -16 -10 -23.5 0 -23.5C10 -23.5 19 -16 19 -2Z" fill={`url(#${g})`} />
      {simple
        ? null
        : [-12, -6, 0, 6, 12].map((x) => (
            <path
              key={x}
              d={`M${x * 0.5} -22.6Q${x * 0.95} -12 ${x} -3`}
              stroke={tone.dark}
              strokeOpacity={0.35}
              strokeWidth={0.7}
              fill="none"
            />
          ))}
      <rect x={-21} y={-6} width={42} height={8.5} rx={4} fill={tone.mid} />
      {simple
        ? null
        : ribs.map((x) => (
            <line key={x} x1={x} y1={-4.6} x2={x} y2={1.2} stroke={tone.dark} strokeOpacity={0.45} strokeWidth={1.1} strokeLinecap="round" />
          ))}
      <rect x={-21} y={-6} width={42} height={2.6} rx={1.3} fill={tone.light} opacity={0.35} />
      <circle cx={0} cy={-25} r={5.4} fill={tone.light} />
      {simple ? null : (
        <>
          <circle cx={0.8} cy={-24} r={5} fill={tone.mid} opacity={0.55} />
          <circle cx={-1.6} cy={-26.8} r={2} fill={glint} opacity={0.35} />
        </>
      )}
    </g>
  );
}

export function TopHat(props: AccessoryProps) {
  const { anchors, fabric, id, simple } = props;
  const tone = fabricTones(fabric);
  const g = `${id}-tophat`;
  return (
    <g transform={place(50, anchors.head.y, headScale(props) * 0.92, 3)}>
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={inkLight} />
          <stop offset="0.35" stopColor={ink} />
          <stop offset="1" stopColor="oklch(0.16 0.01 265)" />
        </linearGradient>
      </defs>
      <ellipse cx={0} cy={0} rx={25} ry={4.6} fill={ink} />
      <path d="M-14 -0.5L-15.2 -27C-15.2 -29.5 15.2 -29.5 15.2 -27L14 -0.5C14 1.6 -14 1.6 -14 -0.5Z" fill={`url(#${g})`} />
      <path d="M-14.3 -7.5L14.3 -7.5L14 -1C14 0.8 -14 0.8 -14 -1Z" fill={tone.mid} />
      <path d="M-14.3 -7.5L14.3 -7.5" stroke={tone.light} strokeWidth={0.8} />
      <ellipse cx={0} cy={-27.6} rx={15.2} ry={2.4} fill={inkLight} />
      {simple ? null : (
        <>
          <path d="M-10.5 -24L-10 -10" stroke={glint} strokeOpacity={0.25} strokeWidth={1.6} strokeLinecap="round" />
          <path d="M-23 -0.6C-14 3 14 3 23 -0.6" stroke={inkLight} strokeWidth={0.8} fill="none" />
        </>
      )}
    </g>
  );
}

export function Crown(props: AccessoryProps) {
  const { anchors, fabric, id, simple } = props;
  const tone = fabricTones(fabric);
  const g = `${id}-crown`;
  return (
    <g transform={place(50, anchors.head.y + 2.5, headScale(props) * 0.72, -6)}>
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="0.3" y2="1">
          <stop offset="0" stopColor={goldLight} />
          <stop offset="0.45" stopColor={gold} />
          <stop offset="1" stopColor={goldDark} />
        </linearGradient>
      </defs>
      <path
        d="M-17 0L-18.5 -17L-9 -9L0 -21L9 -9L18.5 -17L17 0C10 1.6 -10 1.6 -17 0Z"
        fill={`url(#${g})`}
        stroke={goldDark}
        strokeWidth={0.8}
        strokeLinejoin="round"
      />
      <path d="M-17 -4.6C-10 -3.2 10 -3.2 17 -4.6" stroke={goldDark} strokeWidth={0.9} fill="none" />
      {[-18.5, 0, 18.5].map((x) => (
        <circle key={x} cx={x} cy={x === 0 ? -21.6 : -17.6} r={2} fill={goldLight} stroke={goldDark} strokeWidth={0.6} />
      ))}
      <circle cx={0} cy={-1.8} r={2.2} fill={tone.mid} />
      {simple ? null : (
        <>
          <circle cx={-9} cy={-1.9} r={1.4} fill={tone.light} />
          <circle cx={9} cy={-1.9} r={1.4} fill={tone.light} />
          <circle cx={-0.6} cy={-2.5} r={0.7} fill={glint} />
        </>
      )}
    </g>
  );
}

const BLADES = [
  'M-3 4C-5 -3 -9 -7 -7 -15C-4 -9 1 -6 3 2Z',
  'M0 4C1 -4 5 -9 11 -11C8 -6 6 -1 5 4Z',
  'M-4 4C-8 1 -13 0 -15 -5C-10 -4 -5 -2 -1 2Z',
];

/** A quiff of longer fur standing up from the top of the head. */
export function Tuft({ anchors, palette, simple }: AccessoryProps) {
  return (
    <g transform={place(50, anchors.top + 5, 1.1)}>
      {BLADES.map((d) => (
        <path key={d} d={d} fill={palette.dark} />
      ))}
      {BLADES.map((d) => (
        <path key={d} d={d} fill={palette.base} transform="translate(-0.3 0.6) scale(0.86)" />
      ))}
      {simple ? null : (
        <path
          d="M-4.6 0C-6 -4 -7.4 -7 -6.6 -12.4M1.6 0C3 -4 6 -7.4 9 -9.4"
          stroke={palette.sheen}
          strokeOpacity={0.55}
          strokeWidth={0.6}
          strokeLinecap="round"
          fill="none"
        />
      )}
    </g>
  );
}
