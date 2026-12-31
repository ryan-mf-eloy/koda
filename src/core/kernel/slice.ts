import type { Clock } from './clock';

/**
 * How long one write of a longer job may hold the Core thread before it commits what it has (L27
 * §5.1 B15). The commit itself still follows, so this is below the 4 ms of the budget.
 */
export const WRITE_SLICE_MS = 3;

/** Tells when the slice that starts now is over. Work that asks always does one step first. */
export function slice(clock: Pick<Clock, 'now'>, ms = WRITE_SLICE_MS): () => boolean {
  const until = clock.now() + ms;
  return () => clock.now() >= until;
}
