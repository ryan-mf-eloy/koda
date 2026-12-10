import {
  fabricTones,
  glint,
  gold,
  goldDark,
  goldLight,
  hair,
  hairLight,
  leaf,
  leafDark,
  place,
  type AccessoryProps,
} from './materials';

const MOUSTACHE_HALF =
  'M0 -0.6C-2.6 -3.2 -7.4 -3.4 -10.2 -0.6C-11.6 0.8 -13.8 1.2 -15.6 -0.6C-15.2 3 -12 4.8 -8.6 3.6C-5.4 2.6 -2.4 1.8 0 1.6Z';

/** A curled handlebar moustache under the eyes. */
export function Moustache({ anchors, boost, simple }: AccessoryProps) {
  const y = anchors.eyes.y + (anchors.mouth.y - anchors.eyes.y) * boost;
  return (
    <g transform={place(50, y, Math.min(1.5, 1.05 * boost))}>
      <path d={MOUSTACHE_HALF} fill={hair} />
      <path d={MOUSTACHE_HALF} fill={hair} transform="scale(-1 1)" />
      {simple ? null : (
        <path
          d="M-2 -1.2C-4.4 -2.4 -7.4 -2.2 -9.4 -0.6M2 -1.2C4.4 -2.4 7.4 -2.2 9.4 -0.6"
          stroke={hairLight}
          strokeWidth={0.8}
          strokeLinecap="round"
          fill="none"
        />
      )}
    </g>
  );
}

/** A cigar in the corner of the mouth, ember glowing and a thin curl of smoke. */
export function Cigar({ anchors, boost, simple }: AccessoryProps) {
  const y = anchors.eyes.y + (anchors.mouth.y - anchors.eyes.y + 0.5) * boost;
  return (
    <g transform={place(57, y, Math.min(1.6, 1.2 * boost), 14)}>
      <rect x={0} y={-2.1} width={21} height={4.2} rx={2.1} fill={leaf} />
      <rect x={0} y={0.4} width={21} height={1.7} rx={0.85} fill={leafDark} opacity={0.6} />
      <rect x={3} y={-2.1} width={3.2} height={4.2} fill={gold} />
      <rect x={3} y={-2.1} width={3.2} height={1.2} fill={goldLight} opacity={0.7} />
      <rect x={19.4} y={-2.1} width={2.6} height={4.2} rx={1.2} fill="oklch(0.78 0.01 80)" />
      <circle className="km-ember" cx={22} cy={0} r={1.5} fill="oklch(0.72 0.19 40)" />
      {simple ? null : (
        <path
          className="km-smoke"
          d="M23 -2.6C21 -6 25.4 -7.6 23.6 -11C22.4 -13.4 24.6 -15 24 -17"
          fill="none"
          stroke={glint}
          strokeOpacity={0.5}
          strokeWidth={1}
          strokeLinecap="round"
        />
      )}
    </g>
  );
}

/** A gold hoop with a small bead, hanging at the side. */
export function Earring({ anchors, fabric, simple }: AccessoryProps) {
  const tone = fabricTones(fabric);
  const { x, y } = anchors.ear;
  return (
    <g transform={place(x, y, 1.3)}>
      <g className="km-earring">
      <circle cx={0} cy={0} r={1.4} fill={goldDark} />
      <circle cx={0} cy={4.6} r={4} fill="none" stroke={goldDark} strokeWidth={1.8} />
      <circle cx={0} cy={4.6} r={4} fill="none" stroke={gold} strokeWidth={1.1} />
      <circle cx={0} cy={8.8} r={1.9} fill={tone.mid} />
      {simple ? null : (
        <>
          <path d="M-3 2.4A3.6 3.6 0 0 1 -0.6 0.8" stroke={goldLight} strokeWidth={0.6} fill="none" />
          <circle cx={-0.6} cy={8.2} r={0.6} fill={glint} opacity={0.8} />
        </>
      )}
      </g>
    </g>
  );
}
