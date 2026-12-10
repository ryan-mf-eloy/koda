import type { AgentMood } from '@/domain';
import type { MascotPalette } from './color';
import type { MascotShapeDef } from './shapes';

export interface MascotExtrasProps {
  mood: AgentMood;
  shape: MascotShapeDef;
  palette: MascotPalette;
}

const SPARKLE = 'M0 -1Q0.14 -0.14 1 0Q0.14 0.14 0 1Q-0.14 0.14 -1 0Q-0.14 -0.14 0 -1Z';

const sparkles = [
  { x: 9, y: 15, s: 4.6, delay: 0.12 },
  { x: 55, y: 11, s: 3.4, delay: 0.24 },
  { x: 57.5, y: 33, s: 2.6, delay: 0.36 },
];

/** Mood ornaments drawn around the body: orbit dots, working ring, sparkles, badge, z's. */
export function MascotExtras({ mood, shape, palette }: MascotExtrasProps) {
  switch (mood) {
    case 'thinking': {
      const y = Math.max(2.5, shape.top - 6);
      return (
        <g transform={`translate(32 ${y})`} fill={palette.ring}>
          {[0, 1, 2].map((i) => (
            <g key={i} className="km-orbit-x" data-i={i} style={{ animationDelay: `${-i * 0.8}s` }}>
              <g className="km-orbit-y" style={{ animationDelay: `${-i * 0.8 - 0.6}s` }}>
                <circle r={1.9} />
              </g>
            </g>
          ))}
        </g>
      );
    }
    case 'working':
      return (
        <circle
          className="km-ring"
          cx={32}
          cy={33}
          r={30}
          fill="none"
          stroke={palette.ring}
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeDasharray="0.1 6.2"
          opacity={0.8}
        />
      );
    case 'success':
      return (
        <g fill={palette.ring}>
          {sparkles.map(({ x, y, s, delay }) => (
            <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
              <path className="km-sparkle" d={SPARKLE} style={{ animationDelay: `${delay}s` }} />
            </g>
          ))}
        </g>
      );
    case 'waiting':
      return (
        <g transform={`translate(52 ${shape.top + 3})`}>
          <g className="km-badge">
            <circle r={7} fill="var(--warning)" />
            <path
              d="M-2.1 -1.7Q-2.1 -3.9 0 -3.9Q2.1 -3.9 2.1 -1.9Q2.1 -0.6 0.6 0.1Q0 0.5 0 1.3"
              fill="none"
              stroke="var(--bg-canvas)"
              strokeWidth={1.8}
              strokeLinecap="round"
            />
            <circle cy={3.5} r={1.05} fill="var(--bg-canvas)" />
          </g>
        </g>
      );
    case 'sleeping':
      return (
        <g fill="var(--fg-muted)" fontFamily="var(--font-sans)" fontWeight={700}>
          <g transform={`translate(47 ${shape.top + 4})`}>
            <text className="km-z" fontSize={9}>
              z
            </text>
          </g>
          <g transform={`translate(53 ${shape.top - 3})`}>
            <text className="km-z" fontSize={7} style={{ animationDelay: '-1.5s' }}>
              z
            </text>
          </g>
        </g>
      );
    default:
      return null;
  }
}
