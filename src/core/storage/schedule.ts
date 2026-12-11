import type { Clock } from '../kernel';
import type { Jobs } from './ports';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Recurring maintenance (L02 §5.6, §5.7, §5.8): each kind is one durable job, deduplicated by its
 * kind, that re-enqueues itself when it finishes. `firstDelayMs` is the delay after boot.
 */
export const RECURRING = {
  'feed.prune': { everyMs: 10 * MINUTE, firstDelayMs: 10 * MINUTE },
  'storage.retention': { everyMs: DAY, firstDelayMs: 15 * MINUTE },
  'blobs.gc': { everyMs: 6 * HOUR, firstDelayMs: 10 * MINUTE },
  'blobs.reconcile': { everyMs: 7 * DAY, firstDelayMs: DAY },
  /** Hourly check; backs up when the newest daily backup is older than 24 h (§5.8). */
  'storage.dailyBackup': { everyMs: HOUR, firstDelayMs: 0 },
} as const;

export type RecurringKind = keyof typeof RECURRING;

export function isRecurring(kind: string): kind is RecurringKind {
  return Object.hasOwn(RECURRING, kind);
}

/** Enqueues each recurring job that has no non-terminal row (boot). */
export function scheduleRecurring(jobs: Jobs, clock: Clock): void {
  for (const [kind, spec] of Object.entries(RECURRING)) {
    jobs.enqueue({ kind, dedupKey: kind, runAt: clock.now() + spec.firstDelayMs, priority: -1 });
  }
}

/** Completes the running job `id` and enqueues the next run of its kind. */
export function scheduleNext(jobs: Jobs, clock: Clock, kind: RecurringKind, id: string): void {
  jobs.complete(id);
  jobs.enqueue({
    kind,
    dedupKey: kind,
    runAt: clock.now() + RECURRING[kind].everyMs,
    priority: -1,
  });
}
