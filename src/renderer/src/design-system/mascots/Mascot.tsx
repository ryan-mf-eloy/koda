import { useId, useMemo, useRef, type CSSProperties } from 'react';
import type { AgentMood, MascotSpec } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { usePreferences, useReducedMotion } from '@/shared/preferences';
import { mascotPalette } from './color';
import { MascotExtras } from './MascotExtras';
import { MascotFace } from './MascotFace';
import { blinkTiming } from './seed';
import { shapeDefs } from './shapes';
import { DETAIL_MIN, mascotPixels, RICH_MIN, type MascotSize } from './sizes';
import { useMascotLife } from './use-mascot-life';
import './mascot.css';

export interface MascotProps {
  spec: MascotSpec;
  mood?: AgentMood;
  /** Named size or pixels. */
  size?: MascotSize;
  /** Set false for a still drawing (lists of many, pickers). */
  animated?: boolean;
  /** Mood ornaments around the body (orbit, ring, badge, z's). Default true. */
  extras?: boolean;
  /** Accessible name. Without it the mascot is decorative (aria-hidden). */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/** Moods whose eyes track the pointer. */
const GAZE_MOODS: ReadonlySet<AgentMood> = new Set(['idle', 'speaking']);

/** A Koda: an agent's small vinyl-toy character, drawn from its spec and animated by mood. */
export function Mascot({
  spec,
  mood = 'idle',
  size = 'md',
  animated = true,
  extras = true,
  label,
  className,
  style,
}: MascotProps) {
  const ref = useRef<SVGSVGElement>(null);
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const px = mascotPixels(size);
  const detail = px >= DETAIL_MIN;
  const rich = px >= RICH_MIN;
  const shape = shapeDefs[spec.shape] ?? shapeDefs.blob;
  const palette = useMemo(() => mascotPalette(spec.hue), [spec.hue]);
  const blink = useMemo(() => blinkTiming(spec.seed), [spec.seed]);

  const reduced = useReducedMotion();
  const preference = usePreferences((state) => state.animateMascots);
  const live = animated && preference && !reduced;
  useMascotLife(ref, { enabled: live, gaze: live && detail && GAZE_MOODS.has(mood) });

  const body = `${id}-body`;
  const glow = `${id}-glow`;
  const shade = `${id}-shade`;
  const contact = `${id}-contact`;

  const pose =
    mood === 'sleeping'
      ? 'translate(32 55) scale(1.05 0.93) translate(-32 -55)'
      : mood === 'error'
        ? 'translate(32 55) scale(1.01 0.97) translate(-32 -55)'
        : undefined;

  return (
    <svg
      ref={ref}
      viewBox="0 0 64 64"
      width={px}
      height={px}
      className={cn('km shrink-0', className)}
      data-mood={mood}
      data-animate={live ? 'true' : 'false'}
      data-detail={detail ? 'true' : 'false'}
      style={
        {
          ...style,
          '--km-blink-dur': `${blink.duration}s`,
          '--km-blink-delay': `${blink.delay}s`,
        } as CSSProperties
      }
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <defs>
        <linearGradient id={body} x1="0.15" y1="0.05" x2="0.85" y2="1">
          <stop offset="0" stopColor={palette.bodyLight} />
          <stop offset="1" stopColor={palette.bodyDark} />
        </linearGradient>
        <radialGradient id={glow} cx="0.32" cy="0.22" r="0.55">
          <stop offset="0" stopColor={palette.highlight} stopOpacity="0.75" />
          <stop offset="0.55" stopColor={palette.highlight} stopOpacity="0.12" />
          <stop offset="1" stopColor={palette.highlight} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={shade} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.55" stopColor={palette.shade} stopOpacity="0" />
          <stop offset="1" stopColor={palette.shade} stopOpacity="0.45" />
        </linearGradient>
        <radialGradient id={contact}>
          <stop offset="0" stopColor={palette.shade} stopOpacity="0.55" />
          <stop offset="1" stopColor={palette.shade} stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse className="km-shadow" cx={32} cy={58} rx={17} ry={3.2} fill={`url(#${contact})`} />
      <g className="km-body">
        <g transform={pose}>
          <path d={shape.path} fill={`url(#${body})`} />
          <path d={shape.path} fill={`url(#${shade})`} />
          <path d={shape.path} fill={`url(#${glow})`} />
          <path
            d={shape.path}
            fill="none"
            stroke={palette.shade}
            strokeOpacity={0.28}
            strokeWidth={detail ? 0.9 : 1.6}
          />
          {detail ? (
            <ellipse
              cx={shape.glint.x}
              cy={shape.glint.y}
              rx={shape.glint.rx}
              ry={shape.glint.ry}
              transform={`rotate(${shape.glint.rotate} ${shape.glint.x} ${shape.glint.y})`}
              fill={palette.highlight}
              opacity={0.85}
            />
          ) : null}
          <MascotFace
            shape={shape}
            eyes={spec.eyes}
            mood={mood}
            palette={palette}
            detail={detail}
            rich={rich}
          />
        </g>
      </g>
      {detail && extras ? <MascotExtras mood={mood} shape={shape} palette={palette} /> : null}
    </svg>
  );
}
