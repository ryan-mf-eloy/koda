import type { CSSProperties } from 'react';
import { Mascot, randomMascot } from '@/design-system/mascots';
import { useReducedMotion } from '@/shared/preferences';
import './onboarding.css';

interface Drifter {
  seed: string;
  left: string;
  top: string;
  size: number;
  /** Seconds per loop. */
  duration: number;
  delay: number;
  dx: number;
  dy: number;
  rotate: number;
}

const DRIFTERS: Drifter[] = [
  {
    seed: 'kd-1',
    left: '6%',
    top: '12%',
    size: 96,
    duration: 26,
    delay: -4,
    dx: 28,
    dy: 18,
    rotate: 8,
  },
  {
    seed: 'kd-2',
    left: '18%',
    top: '68%',
    size: 64,
    duration: 31,
    delay: -12,
    dx: -22,
    dy: -26,
    rotate: -10,
  },
  {
    seed: 'kd-3',
    left: '78%',
    top: '8%',
    size: 72,
    duration: 29,
    delay: -7,
    dx: -30,
    dy: 22,
    rotate: 6,
  },
  {
    seed: 'kd-4',
    left: '86%',
    top: '58%',
    size: 112,
    duration: 34,
    delay: -18,
    dx: -18,
    dy: -30,
    rotate: -6,
  },
  {
    seed: 'kd-5',
    left: '4%',
    top: '42%',
    size: 48,
    duration: 23,
    delay: -9,
    dx: 24,
    dy: -16,
    rotate: 12,
  },
  {
    seed: 'kd-6',
    left: '64%',
    top: '82%',
    size: 56,
    duration: 27,
    delay: -2,
    dx: 20,
    dy: -20,
    rotate: -8,
  },
  {
    seed: 'kd-7',
    left: '36%',
    top: '4%',
    size: 44,
    duration: 25,
    delay: -15,
    dx: -16,
    dy: 18,
    rotate: 10,
  },
  {
    seed: 'kd-8',
    left: '92%',
    top: '30%',
    size: 40,
    duration: 22,
    delay: -6,
    dx: -14,
    dy: 16,
    rotate: -12,
  },
  {
    seed: 'kd-9',
    left: '30%',
    top: '86%',
    size: 80,
    duration: 32,
    delay: -20,
    dx: 18,
    dy: -22,
    rotate: 7,
  },
];

/** Very low-contrast mascots drifting behind the onboarding card. Decorative. */
export function DriftingBackdrop() {
  const reduced = useReducedMotion();
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {DRIFTERS.map((drifter) => (
        <span
          key={drifter.seed}
          className="ob-drift absolute opacity-[0.09] light:opacity-[0.12]"
          data-still={reduced ? 'true' : 'false'}
          style={
            {
              left: drifter.left,
              top: drifter.top,
              '--ob-dur': `${drifter.duration}s`,
              '--ob-delay': `${drifter.delay}s`,
              '--ob-dx': `${drifter.dx}px`,
              '--ob-dy': `${drifter.dy}px`,
              '--ob-rot': `${drifter.rotate}deg`,
            } as CSSProperties
          }
        >
          <Mascot
            spec={randomMascot(drifter.seed)}
            size={drifter.size}
            animated={false}
            extras={false}
          />
        </span>
      ))}
    </div>
  );
}
