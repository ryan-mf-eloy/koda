import type { WriteTx } from '../../db';
import { accept, recordSkips } from './accept';
import type { AutomationsCtx } from './context';
import { nextOccurrence, occurrencesUntil, type Occurrence } from './cron';
import { patchAutomation, readAutomation, type AutomationRow } from './rows';

/** What a schedule owes at a moment: occurrences that are due and those that were missed (§5.1–5.3). */

/** Up to this late an occurrence is on time. */
export const GRACE = 120_000;
const DAY = 24 * 3_600_000;
const FORGOTTEN = 7 * DAY;
/** A watermark this far ahead of the clock was written by a clock that was wrong (R4710). */
const AHEAD = DAY;

const occurrenceKey = (at: number) => `s:${at}`;

/** When it fires next, and never at or before what already fired. */
export function nextRun(
  automation: Pick<AutomationRow, 'trigger_kind' | 'cron' | 'tz'>,
  after: number,
): number | null {
  if (automation.trigger_kind !== 'schedule' || automation.cron === null || automation.tz === null)
    return null;
  return nextOccurrence(automation.cron, automation.tz, after)?.at ?? null;
}

/** Splits missed occurrences into those to run now and those to report as one row. */
function divide(automation: AutomationRow, missed: readonly Occurrence[]) {
  const keep = { skip: 0, 'run-once': 1, 'catch-up': automation.catch_up_max };
  const from = Math.max(0, missed.length - keep[automation.missed_policy]);
  return { rest: missed.slice(0, from), run: missed.slice(from) };
}

/**
 * Where to go on from. A clock that was wrong left a mark in its future, which would keep the
 * schedule silent until then: that mark is put aside. When the clock comes to it after all, the
 * wrong time was the one in between, and nothing up to the mark is due again.
 */
function resume(last: number, now: number, id: string, aside: Map<string, number>): number {
  if (last > now + AHEAD) {
    aside.set(id, Math.max(last, aside.get(id) ?? 0));
    return now;
  }
  const mark = aside.get(id);
  if (mark === undefined || mark > now) return last;
  aside.delete(id);
  return Math.max(last, mark);
}

/**
 * Fires everything up to now in one transaction with the watermark, so a second scan or a restart
 * finds nothing left to do.
 */
export function scan(
  ctx: AutomationsCtx,
  tx: WriteTx,
  automationId: string,
  /** Marks that lie ahead of the clock, by automation. */
  aside = new Map<string, number>(),
): void {
  const automation = readAutomation(tx.conn, automationId);
  if (!automation || automation.enabled === 0 || automation.cron === null || automation.tz === null)
    return;
  // Without a next time the timer has nothing to wait for until the automation comes back.
  if (ctx.elsewhere?.fires(automationId))
    return patchAutomation(tx.conn, automationId, { next_run_at: null });
  const now = ctx.clock.now();
  const last = resume(automation.last_scheduled_at ?? now, now, automationId, aside);
  const listed = occurrencesUntil(automation.cron, automation.tz, {
    after: Math.max(last, now - FORGOTTEN),
    until: now,
  });
  const { rest, run } = divide(
    automation,
    listed.filter(({ at }) => at <= now - GRACE),
  );
  const newest = Math.max(last, listed.at(-1)?.at ?? last);
  patchAutomation(tx.conn, automationId, {
    last_scheduled_at: newest,
    next_run_at: nextRun(automation, Math.max(now, newest)),
  });
  const [first, final] = [rest[0], rest.at(-1)];
  if (first && final)
    recordSkips(ctx, tx, automation, {
      reason: 'missed',
      cause: 'schedule',
      ref: `missed:${final.at}`,
      from: first.at,
      to: final.at,
      count: rest.length,
    });
  const due = listed.filter(({ at }) => at > now - GRACE);
  for (const [cause, occurrences] of [
    ['catch-up', run],
    ['schedule', due],
  ] as const) {
    for (const { at, local } of occurrences) {
      const result = accept(ctx, tx, automation, {
        cause,
        scheduledAt: at,
        local,
        key: occurrenceKey(at),
      });
      if (result.status === 'refused') return;
    }
  }
}
