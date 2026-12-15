import type { CancelTimer, Clock } from '../../kernel';
import { localDay } from './periods';

/**
 * The period rollover of L09 §5.13 (L06 row 29): at each local midnight of the workspace zone the
 * day budgets (and on the 1st the month budget) start a new period, so `budget.changed` is
 * emitted and `held(budget)` runs are re-evaluated. Timed on the injected clock.
 */

const HOUR = 3_600_000;
const MINUTE = 60_000;

/** The first minute after `now` whose local day differs from `now`'s (within 26 hours). */
export function nextDayStart(now: number, zone: string): number {
  const today = localDay(now, zone);
  let lo = now;
  let hi = now + HOUR;
  while (localDay(hi, zone) === today && hi - now < 26 * HOUR) {
    lo = hi;
    hi += HOUR;
  }
  while (hi - lo > MINUTE) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (localDay(mid, zone) === today) lo = mid;
    else hi = mid;
  }
  // Day boundaries fall on a whole minute in every IANA zone.
  return Math.ceil(hi / MINUTE) * MINUTE;
}

export function createRolloverTimer(
  clock: Clock,
  zone: () => string,
  onRollover: (monthChanged: boolean) => void,
) {
  let cancel: CancelTimer | undefined;
  const arm = (): void => {
    cancel?.();
    const now = clock.now();
    const at = nextDayStart(now, zone());
    const month = localDay(now, zone()).slice(0, 7);
    cancel = clock.setTimer(at - now, () => {
      cancel = undefined;
      onRollover(localDay(clock.now(), zone()).slice(0, 7) !== month);
      arm();
    });
  };
  return {
    start: arm,
    stop(): void {
      cancel?.();
      cancel = undefined;
    },
  };
}
