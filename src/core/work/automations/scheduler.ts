import { asKodaError } from '../../kernel';
import type { AutomationsCtx } from './context';
import { scan } from './schedule';

/** The one timer of all schedules, the watch on the clock and the wake timer (L18 §5.1–5.4). */

const WATCH = 60_000;
/** A wall clock that moved this much more or less than the timer did has been set. */
const JUMP = 120_000;
const DAY = 24 * 3_600_000;
const WAKE_EARLY = 60_000;

interface Due {
  id: string;
  at: number | null;
}

export function createScheduler(ctx: AutomationsCtx) {
  const { db, clock } = ctx;
  let cancelTimer: (() => void) | undefined;
  let running = false;

  /** Schedules whose last scan failed, with the occurrence that is due. An edit moves it. */
  const failed = new Map<string, { at: number | null; retry: number }>();
  const waits = ({ id, at }: Due) => {
    const failure = failed.get(id);
    return failure?.at === at && failure.retry > clock.now();
  };

  const soonest = () =>
    db.conn
      .prepare<[number], Due & { at: number }>(
        `select id, next_run_at as at from automations
          where enabled = 1 and next_run_at is not null order by next_run_at limit ?`,
      )
      .all(failed.size + 1)
      .find((due) => !waits(due));

  function scanAll(where: string, ...values: number[]): void {
    const rows = db.conn
      .prepare<number[], Due>(
        `select id, next_run_at as at from automations where enabled = 1 and trigger_kind = 'schedule' ${where} order by next_run_at`,
      )
      .all(...values);
    for (const { id, at } of rows) {
      if (values.length > 0 && waits({ id, at })) continue;
      failed.delete(id);
      try {
        db.write((tx) => scan(ctx, tx, id));
      } catch (error) {
        failed.set(id, { at, retry: clock.now() + WATCH });
        ctx.logger.warn('automation schedule could not be read', {
          automationId: id,
          code: asKodaError(error).code,
        });
      }
    }
  }

  function arm(): void {
    cancelTimer?.();
    cancelTimer = undefined;
    const next = running ? soonest() : undefined;
    if (!next && (!running || failed.size === 0)) return;
    const armedAt = clock.now();
    const retries = [...failed.values()].map(({ retry }) => retry).filter((at) => at > armedAt);
    const at = Math.min(next?.at ?? Infinity, ...retries);
    const wait = Math.min(WATCH, Math.max(0, at - armedAt));
    cancelTimer = clock.setTimer(wait, () => {
      cancelTimer = undefined;
      // A jump changes what every schedule owes, also those that are not due by the new time.
      if (Math.abs(clock.now() - armedAt - wait) > JUMP) scanAll('');
      else scanAll('and next_run_at <= ?', clock.now());
      arm();
    });
  }

  return {
    /** After a change of any schedule. */
    arm,
    start() {
      running = true;
      scanAll('');
      arm();
    },
    stop() {
      running = false;
      cancelTimer?.();
      cancelTimer = undefined;
    },
    /** The computer woke up. */
    resumed() {
      if (!running) return;
      scanAll('');
      arm();
    },
    /** The computer is about to sleep. */
    suspended() {
      const next = running && ctx.settings.wakeToRun() ? soonest() : undefined;
      if (!next || next.at - clock.now() > DAY) return ctx.wake(null);
      ctx.logger.info('wake timer set for an automation', { automationId: next.id });
      ctx.wake(Math.max(clock.now(), next.at - WAKE_EARLY));
    },
    wakeSettingChanged() {
      if (!ctx.settings.wakeToRun()) ctx.wake(null);
    },
  };
}

export type Scheduler = ReturnType<typeof createScheduler>;
