import { useMemo } from 'react';
import { useQuery } from '@/services';

/**
 * A due date is a day. The Core stores a moment of it, 00:00 for an issue that was imported, and
 * reads the day in the zone of the setting `timezone` (L17 §5.10.3), so the screens do as well.
 */

const DAY_MS = 86_400_000;
/** The time of day that a picked date gets. */
const EVENING = 'T18:00:00Z';

/** The wall time that `zone` shows at `at`, as the milliseconds a clock in UTC would show for it. */
function wall(at: number, zone: string | undefined): number {
  const part: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
  for (const { type, value } of format.formatToParts(at)) part[type] = Number(value);
  const { year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0 } = part;
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

/** `YYYY-MM-DD` of a moment; undefined for a text that is no time. */
export function dayIn(zone: string | undefined, iso: string): string | undefined {
  const at = Date.parse(iso);
  return Number.isNaN(at) ? undefined : new Date(wall(at, zone)).toISOString().slice(0, 10);
}

/** The moment that a picked day is stored as. */
export function eveningOf(zone: string | undefined, day: string): string {
  const target = Date.parse(day + EVENING);
  let at = target;
  // The second step is for a clock change between the first guess and the day.
  for (let step = 0; step < 2; step += 1) at += target - wall(at, zone);
  return new Date(at).toISOString();
}

/** Whole days from `from` to `to`, both `YYYY-MM-DD`. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** The zone of the setting; undefined for the one of this computer. */
export function useZone(): string | undefined {
  const setting = useQuery('settings.all', {}).data?.workspace['timezone'];
  return useMemo(() => {
    if (typeof setting !== 'string' || setting === 'auto') return undefined;
    try {
      return new Intl.DateTimeFormat('en-US', { timeZone: setting }).resolvedOptions().timeZone;
    } catch {
      return undefined;
    }
  }, [setting]);
}
