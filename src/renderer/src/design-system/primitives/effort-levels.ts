import type { ReasoningEffort } from '@/domain';

/**
 * The canonical effort ladder of L04 §5.6, cheapest first. A model's profile lists the subset it
 * accepts (`Model.efforts`); the slider shows exactly those.
 */
export const EFFORT_LADDER: readonly ReasoningEffort[] = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
];

/** The steps shown when no model is in context (galleries, the global default). */
export const effortLevels: readonly ReasoningEffort[] = ['low', 'medium', 'high', 'max'];

/** Levels in ladder order, whatever order they were given in. */
export function sortEfforts(levels: Iterable<ReasoningEffort>): ReasoningEffort[] {
  const set = new Set(levels);
  return EFFORT_LADDER.filter((level) => set.has(level));
}

/** Nearest step for a 0–1 position along a track of `count` steps (clamped). */
export function effortStepFromRatio(ratio: number, count = effortLevels.length): number {
  const last = Math.max(0, count - 1);
  if (!Number.isFinite(ratio)) return 0;
  return Math.min(last, Math.max(0, Math.round(ratio * last)));
}

/** Step after a key press, or `null` when the key does not move the slider. */
export function nextEffortStep(
  index: number,
  key: string,
  count = effortLevels.length,
): number | null {
  const last = Math.max(0, count - 1);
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

/**
 * The look of a step (`low` · `medium` · `high` · `max`): by its place on the track, so the last
 * level of any model glows and the fill deepens the same way for three levels or six.
 */
export function effortTone(index: number, count: number): 'low' | 'medium' | 'high' | 'max' {
  const last = count - 1;
  if (last <= 0) return 'medium';
  if (index >= last) return 'max';
  const ratio = index / last;
  return ratio >= 2 / 3 ? 'high' : ratio >= 1 / 3 ? 'medium' : 'low';
}
