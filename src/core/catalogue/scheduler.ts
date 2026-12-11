import type { CancelTimer, Clock, Logger } from '../kernel';
import type { KernelMeta } from '../db';
import type { CatalogueSettings } from './ports';
import { failuresToday, utcDay } from './refresh';

/**
 * When the background refresh runs (L04 §5.3): 60 s after boot, then every
 * `catalogue.refreshHours`; after a failure, again in 1 h, at most 3 failed tries per UTC day (the
 * next try then waits for the next day or the regular interval, whichever is later). Not started
 * in safe mode (L01 §5.3). Uses the kernel clock, so tests move it with the fake clock.
 */

export const FIRST_REFRESH_DELAY_MS = 60_000;
export const RETRY_DELAY_MS = 60 * 60_000;
export const MAX_FAILURES_PER_DAY = 3;
const HOUR = 60 * 60_000;

export interface RefreshScheduler {
  start(): void;
  stop(): void;
}

export function createRefreshScheduler(deps: {
  clock: Clock;
  logger: Logger;
  meta: KernelMeta;
  settings: CatalogueSettings;
  refresh: () => Promise<unknown>;
}): RefreshScheduler {
  const { clock, meta } = deps;
  let cancel: CancelTimer | undefined;
  let stopped = true;

  const regular = async () => (await deps.settings.refreshHours()) * HOUR;

  const untilNextDay = (now: number) => Date.parse(`${utcDay(now)}T00:00:00.000Z`) + 24 * HOUR - now;

  const schedule = (ms: number) => {
    if (stopped) return;
    cancel?.();
    cancel = clock.setTimer(ms, () => void tick());
  };

  const tick = async () => {
    let delay: number;
    try {
      await deps.refresh();
      delay = await regular();
    } catch {
      const now = clock.now();
      delay =
        failuresToday(meta, now) < MAX_FAILURES_PER_DAY
          ? RETRY_DELAY_MS
          : Math.max(await regular(), untilNextDay(now));
    }
    schedule(delay);
  };

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      schedule(FIRST_REFRESH_DELAY_MS);
    },
    stop() {
      stopped = true;
      cancel?.();
      cancel = undefined;
    },
  };
}
