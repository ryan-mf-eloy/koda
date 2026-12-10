import type { AgentMood, MascotEyes } from '@/domain';
import type { MascotPalette } from './color';
import type { MascotShapeDef } from './shapes';

export interface MascotFaceProps {
  shape: MascotShapeDef;
  eyes: MascotEyes;
  mood: AgentMood;
  palette: MascotPalette;
  /** ≥ 28px: mouths appear. */
  detail: boolean;
  /** ≥ 40px: eye glints and cheeks appear. */
  rich: boolean;
}

/** Base eye radius (x, y) per style, in viewBox units. */
const eyeSize: Record<MascotEyes, [number, number]> = {
  round: [3.9, 3.9],
  oval: [3, 4.6],
  dot: [2.9, 2.9],
  wide: [5.5, 5.5],
};

function OpenEye({
  eyes,
  scale,
  palette,
  glint,
}: {
  eyes: MascotEyes;
  scale: number;
  palette: MascotPalette;
  glint: boolean;
}) {
  const [rx, ry] = eyeSize[eyes];
  const sx = rx * scale;
  const sy = ry * scale;
  if (eyes === 'wide' && glint) {
    const pupil = 3.3 * scale;
    return (
      <>
        <ellipse rx={sx} ry={sy} fill={palette.highlight} />
        <g className="km-look">
          <circle r={pupil} fill={palette.eye} />
          {glint ? (
            <circle cx={-pupil * 0.35} cy={-pupil * 0.4} r={pupil * 0.34} fill="white" />
          ) : null}
        </g>
      </>
    );
  }
  const solid = eyes === 'wide' ? 0.78 : 1;
  return (
    <g className="km-look">
      <ellipse rx={sx * solid} ry={sy * solid} fill={palette.eye} />
      {glint ? (
        <circle cx={-sx * 0.32} cy={-sy * 0.38} r={Math.min(sx, sy) * 0.34} fill="white" />
      ) : null}
    </g>
  );
}

/** Eyes, brows and mouth for a mood. Drawn in the shared 64×64 space. */
export function MascotFace({ shape, eyes, mood, palette, detail, rich }: MascotFaceProps) {
  const boost = detail ? 1 : 1.3;
  const scale = shape.eyeScale * boost;
  const half = shape.eyeGap / 2;
  const positions = [32 - half, 32 + half] as const;
  const ey = shape.eyeY;
  const stroke = 2.3 * boost;
  const arcW = 3.4 * scale;
  const eyeBottom = ey + eyeSize[eyes][1] * scale;
  const mouthY = Math.max(eyeBottom + 3.6, ey + 6.8);

  const eyeTransform =
    mood === 'working'
      ? `scale(1 ${detail ? 0.62 : 0.8})`
      : mood === 'waiting'
        ? 'scale(1.12)'
        : '';
  const eyeScale = mood === 'error' ? scale * 0.92 : scale;

  const renderEye = (x: number, side: -1 | 1) => {
    if (mood === 'success') {
      return (
        <path
          key={x}
          d={`M${x - arcW} ${ey + 1.4}Q${x} ${ey - 3.6 * boost} ${x + arcW} ${ey + 1.4}`}
          fill="none"
          stroke={palette.eye}
          strokeWidth={stroke}
          strokeLinecap="round"
        />
      );
    }
    if (mood === 'sleeping') {
      return (
        <path
          key={x}
          d={`M${x - arcW} ${ey}Q${x} ${ey + 2.8 * boost} ${x + arcW} ${ey}`}
          fill="none"
          stroke={palette.eye}
          strokeWidth={stroke}
          strokeLinecap="round"
        />
      );
    }
    return (
      <g key={x} transform={`translate(${x} ${ey}) ${eyeTransform}`} data-side={side}>
        <OpenEye eyes={eyes} scale={eyeScale} palette={palette} glint={rich} />
      </g>
    );
  };

  const cheeks = rich && mood !== 'error' && mood !== 'sleeping';
  const cheekY = eyeBottom + 2.2;

  return (
    <g className="km-face">
      {cheeks ? (
        <g fill={palette.shade} opacity={0.22}>
          <ellipse cx={positions[0] - 3.6} cy={cheekY} rx={3.2} ry={1.7} />
          <ellipse cx={positions[1] + 3.6} cy={cheekY} rx={3.2} ry={1.7} />
        </g>
      ) : null}
      <g className="km-eyes">
        {renderEye(positions[0], -1)}
        {renderEye(positions[1], 1)}
      </g>
      {mood === 'error' ? (
        <g stroke={palette.eye} strokeWidth={stroke * 0.8} strokeLinecap="round">
          <path
            d={`M${positions[0] - 3} ${ey - 5.6 * scale}L${positions[0] + 3} ${ey - 7.6 * scale}`}
          />
          <path
            d={`M${positions[1] + 3} ${ey - 5.6 * scale}L${positions[1] - 3} ${ey - 7.6 * scale}`}
          />
        </g>
      ) : null}
      {detail ? <Mouth mood={mood} y={mouthY} palette={palette} /> : null}
    </g>
  );
}

function Mouth({ mood, y, palette }: { mood: AgentMood; y: number; palette: MascotPalette }) {
  switch (mood) {
    case 'speaking':
      return (
        <g transform={`translate(32 ${y + 0.6})`}>
          <ellipse className="km-mouth" rx={2.5} ry={2} fill={palette.eye} />
        </g>
      );
    case 'success':
      return (
        <path
          d={`M28.6 ${y - 0.6}Q32 ${y + 3.4} 35.4 ${y - 0.6}`}
          fill={palette.eye}
          stroke={palette.eye}
          strokeWidth={1.4}
          strokeLinejoin="round"
        />
      );
    case 'error':
      return (
        <path
          d={`M29.4 ${y + 1.6}Q32 ${y - 0.6} 34.6 ${y + 1.6}`}
          fill="none"
          stroke={palette.eye}
          strokeWidth={1.8}
          strokeLinecap="round"
        />
      );
    case 'waiting':
      return <ellipse cx={32} cy={y + 0.6} rx={1.4} ry={1.6} fill={palette.eye} />;
    case 'idle':
      return (
        <path
          d={`M30.2 ${y}Q32 ${y + 1.6} 33.8 ${y}`}
          fill="none"
          stroke={palette.eye}
          strokeWidth={1.6}
          strokeLinecap="round"
        />
      );
    default:
      return null;
  }
}
