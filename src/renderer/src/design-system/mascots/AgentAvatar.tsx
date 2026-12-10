import type { AgentMood, MascotSpec } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { useReducedMotion } from '@/shared/preferences';
import { mascotPalette } from './color';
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
  /** Show the small status mark for the agent's mood. Default true. */
  showStatus?: boolean;
  /** Animate the mascot itself. Default true. */
  animated?: boolean;
  /** Ring around the status mark, in the colour of the surface behind. */
  ringClassName?: string;
  /** Fill of the status mark, matching the surface behind. */
  surfaceClassName?: string;
  /** Accessible name; defaults to the agent's name. Pass `null` for decorative avatars. */
  label?: string | null;
  className?: string;
}

/** Busy moods show three dots in the agent's colour; each moves in its own rhythm. */
const busy: Partial<Record<AgentMood, string>> = {
  thinking: 'km-dot-think',
  working: 'km-dot-work',
  speaking: 'km-dot-talk',
};

/** Moods that need a glance get one quiet dot. */
const single: Partial<Record<AgentMood, string>> = {
  waiting: 'bg-warning',
  error: 'bg-danger',
  success: 'bg-success km-status-fade',
};

/** An agent's mascot plus a small, quiet status mark in the corner. */
export function AgentAvatar({
  agent,
  size = 'md',
  showStatus = true,
  animated = true,
  ringClassName = 'ring-canvas',
  surfaceClassName = 'bg-canvas',
  label,
  className,
}: AgentAvatarProps) {
  const reduced = useReducedMotion();
  const px = mascotPixels(size);
  const mood = agent.mood ?? 'idle';
  const name = label === null ? undefined : (label ?? agent.name);
  const dot = Math.max(3, Math.round(px * 0.1));
  const dots = showStatus ? busy[mood] : undefined;
  const flag = showStatus ? single[mood] : undefined;
  const color = mascotPalette(agent.mascot.hue).ring;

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
        className={cn(showStatus && mood === 'sleeping' && 'opacity-60')}
      />
      {dots ? (
        <span
          className={cn(
            'absolute -right-0.5 -bottom-0.5 inline-flex items-center rounded-full ring-2',
            surfaceClassName,
            ringClassName,
          )}
          style={{ gap: Math.max(1, dot / 2.5), padding: `${dot * 0.55}px ${dot * 0.7}px` }}
          aria-hidden
        >
          {(px < 24 ? [0] : [0, 1, 2]).map((i) => (
            <span
              key={i}
              className={cn('rounded-full', !reduced && dots)}
              style={{
                width: dot,
                height: dot,
                background: color,
                animationDelay: `${i * 160}ms`,
              }}
            />
          ))}
        </span>
      ) : null}
      {flag ? (
        <span
          className={cn('absolute right-0 bottom-0 rounded-full ring-2', ringClassName, flag)}
          style={{ width: dot * 1.6, height: dot * 1.6 }}
          aria-hidden
        />
      ) : null}
    </span>
  );
}
