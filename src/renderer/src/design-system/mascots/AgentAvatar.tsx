import type { AgentMood, MascotSpec } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { useReducedMotion } from '@/shared/preferences';
import { Mascot } from './Mascot';
import { mascotPixels, type MascotSize } from './sizes';

/** The parts of an agent an avatar needs. */
export interface AvatarAgent {
  name: string;
  mascot: MascotSpec;
  mood?: AgentMood;
}

export interface AgentAvatarProps {
  agent: AvatarAgent;
  size?: MascotSize;
  /** Show the status ring/dot for the agent's mood. Default true. */
  showStatus?: boolean;
  /** Animate the mascot itself. Default true. */
  animated?: boolean;
  /** Ring around the status dot, in the color of the surface behind. */
  ringClassName?: string;
  /** Accessible name; defaults to the agent's name. Pass `null` for decorative avatars. */
  label?: string | null;
  className?: string;
}

const dotTone: Partial<Record<AgentMood, string>> = {
  waiting: 'bg-warning animate-pulse-soft',
  error: 'bg-danger',
  success: 'bg-success km-status-fade',
};

/** An agent's mascot plus its live status: a rotating ring while working, a dot when it needs you. */
export function AgentAvatar({
  agent,
  size = 'md',
  showStatus = true,
  animated = true,
  ringClassName = 'ring-canvas',
  label,
  className,
}: AgentAvatarProps) {
  const reduced = useReducedMotion();
  const px = mascotPixels(size);
  const mood = agent.mood ?? 'idle';
  const dot = showStatus ? dotTone[mood] : undefined;
  const dotSize = Math.max(6, Math.round(px * 0.26));
  const name = label === null ? undefined : (label ?? agent.name);

  return (
    <span
      className={cn('relative inline-flex shrink-0', className)}
      style={{ width: px, height: px }}
      role={name ? 'img' : undefined}
      aria-label={name}
      aria-hidden={name ? undefined : true}
    >
      <Mascot
        spec={agent.mascot}
        mood={mood}
        size={px}
        animated={animated}
        extras={false}
        className={cn(showStatus && mood === 'sleeping' && 'opacity-55')}
      />
      {showStatus && mood === 'working' ? (
        <svg
          className={cn(
            'pointer-events-none absolute -inset-0.5 text-warning',
            !reduced && 'animate-[spin_1.4s_linear_infinite]',
          )}
          viewBox="0 0 36 36"
          aria-hidden
        >
          <circle
            cx={18}
            cy={18}
            r={17}
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.18}
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
          <circle
            cx={18}
            cy={18}
            r={17}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray="28 72"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      ) : null}
      {dot ? (
        <span
          className={cn('absolute right-0 bottom-0 rounded-full ring-2', ringClassName, dot)}
          style={{ width: dotSize, height: dotSize }}
          aria-hidden
        />
      ) : null}
    </span>
  );
}
