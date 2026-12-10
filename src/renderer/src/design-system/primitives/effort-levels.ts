import type { ReasoningEffort } from '@/domain';

/** Effort levels from cheapest to deepest; the slider's steps. */
export const effortLevels: readonly ReasoningEffort[] = ['low', 'medium', 'high', 'max'];

const last = effortLevels.length - 1;

/** Nearest step for a 0–1 position along the track (clamped). */
export function effortStepFromRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return 0;
  return Math.min(last, Math.max(0, Math.round(ratio * last)));
}

/** Step after a key press, or `null` when the key does not move the slider. */
export function nextEffortStep(index: number, key: string): number | null {
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
    case 'PageUp':
      return Math.min(last, index + 1);
    case 'ArrowLeft':
    case 'ArrowDown':
    case 'PageDown':
      return Math.max(0, index - 1);
    case 'Home':
      return 0;
    case 'End':
      return last;
    default:
      return null;
  }
}
