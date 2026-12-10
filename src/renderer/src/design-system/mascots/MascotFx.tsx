import type { MascotPalette } from './color';
import type { MascotAnchors } from './geometry';
import type { MascotMood } from './performances';

export interface MascotFxProps {
  mood: MascotMood;
  anchors: MascotAnchors;
  palette: MascotPalette;
}

const SPARKLE = 'M0 -1Q0.12 -0.12 1 0Q0.12 0.12 0 1Q-0.12 0.12 -1 0Q-0.12 -0.12 0 -1Z';

/** Quiet ornaments around large mascots. The eyes carry the mood; these only underline it. */
export function MascotFx({ mood, anchors, palette }: MascotFxProps) {
  switch (mood) {
    case 'success':
      return (
        <g fill={palette.sheen}>
          {[
            { x: 14, y: anchors.top + 4, s: 4.6, d: 0 },
            { x: 86, y: anchors.top - 1, s: 3.6, d: 0.5 },
            { x: 89, y: anchors.top + 20, s: 2.6, d: 1 },
          ].map(({ x, y, s, d }) => (
            <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
              <path className="km-sparkle" d={SPARKLE} style={{ animationDelay: `${d}s` }} />
            </g>
          ))}
        </g>
      );
    case 'waiting':
      return (
        <g transform={`translate(84 ${anchors.top + 4})`}>
          <g className="km-badge">
            <circle r={7.5} fill="var(--warning)" />
            <rect x={-1.2} y={-4.6} width={2.4} height={5.6} rx={1.2} fill="var(--bg-canvas)" />
            <circle cy={3.4} r={1.35} fill="var(--bg-canvas)" />
          </g>
        </g>
      );
    case 'sleeping':
      return (
        <g
          fill="var(--fg-muted)"
          fontFamily="var(--font-sans)"
          fontWeight={700}
          transform={`translate(76 ${anchors.top + 2})`}
        >
          <text className="km-z" fontSize={12}>
            z
          </text>
          <text className="km-z" fontSize={9} x={7} y={-8} style={{ animationDelay: '-1.6s' }}>
            z
          </text>
        </g>
      );
    default:
      return null;
  }
}
