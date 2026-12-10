import { motion, useAnimate, type DOMKeyframesDefinition } from 'motion/react';
import { useEffect } from 'react';
import type { MascotSpec } from '@/domain';
import {
  Mascot,
  mascotPalette,
  type MascotMood,
  type MascotReaction,
} from '@/design-system/mascots';
import { Presence } from '@/design-system/motion';
import { ease } from '@/design-system/tokens';
import { useReducedMotion } from '@/shared/preferences';

export interface PreviewStageProps {
  spec: MascotSpec;
  mood: MascotMood;
  reaction: MascotReaction | undefined;
  label: string;
}

/** Hue change: the backdrop eases to the new colour (a one-off, so it may take longer than UI). */
const HUE_SECONDS = 0.6;

/** A small echo of the gesture on the stage itself, so the preview answers even without one. */
const echo: Record<MascotReaction['kind'], { keyframes: DOMKeyframesDefinition; seconds: number }> =
  {
    happy: { keyframes: { y: [0, -5, 0], scale: [1, 1.02, 1] }, seconds: 0.6 },
    nod: { keyframes: { y: [0, 3, 0] }, seconds: 0.45 },
    curious: { keyframes: { rotate: [0, -3, 0] }, seconds: 0.6 },
    oops: { keyframes: { x: [0, -3, 3, -2, 0] }, seconds: 0.4 },
  };

/** The hero area of the live preview: tinted backdrop and the big mascot. */
export function PreviewStage({ spec, mood, reaction, label }: PreviewStageProps) {
  const reduced = useReducedMotion();
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const palette = mascotPalette(spec.hue);

  useEffect(() => {
    if (!reaction || reduced || !scope.current) return;
    const { keyframes, seconds } = echo[reaction.kind];
    const controls = animate(scope.current, keyframes, { duration: seconds, ease: ease.inOut });
    return () => controls.stop();
    // Plays once per reaction key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reaction?.key]);

  return (
    <div className="relative flex h-64 items-center justify-center overflow-hidden">
      <Presence>
        <motion.div
          key={spec.hue}
          aria-hidden
          className="absolute inset-0"
          style={{
            background: `radial-gradient(circle at 50% 55%, ${palette.soft}, transparent 70%)`,
          }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? 0 : HUE_SECONDS, ease: ease.out }}
        />
      </Presence>
      <div ref={scope} className="relative">
        <Mascot spec={spec} mood={mood} reaction={reaction} size="hero" label={label} />
      </div>
    </div>
  );
}
