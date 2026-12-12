/**
 * Local buckets (L21 §5.6): `local_bucket` is `YYYY-MM-DDTHH` and `local_weekday` 0 = Monday …
 * 6 = Sunday, both in the workspace time zone at insert. A DST fall-back hour maps both clock
 * hours to one bucket; spring-forward has no bucket for the missing hour.
 */

export interface LocalBucket {
  bucket: string;
  weekday: number;
}

const WEEKDAYS: Readonly<Record<string, number>> = {
  Mon: 0,
  Tue: 1,
  Wed: 2,
  Thu: 3,
  Fri: 4,
  Sat: 5,
  Sun: 6,
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(zone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
      weekday: 'short',
    });
    formatters.set(zone, formatter);
  }
  return formatter;
}

/** True when the runtime knows `zone` as an IANA time zone. */
export function isKnownZone(zone: string): boolean {
  try {
    formatterFor(zone);
    return true;
  } catch {
    return false;
  }
}

/**
 * The zone buckets use: the `timezone` setting, or the machine's zone for `auto` (L26 §5.5). An
 * unknown stored value falls back to the machine's zone rather than failing the insert.
 */
export function resolveZone(setting: string, machineZone: string): string {
  if (setting !== 'auto' && isKnownZone(setting)) return setting;
  return isKnownZone(machineZone) ? machineZone : 'UTC';
}

const DAY_SEARCH_MS = 26 * 3_600_000;

/**
 * The first instant after `at` whose local day in `zone` differs from `at`'s (the next local
 * midnight, DST days of 23 or 25 hours included). Binary search over the next 26 hours.
 */
export function nextLocalDayAt(at: number, zone: string): number {
  const dayOf = (t: number) => localBucket(t, zone).bucket.slice(0, 10);
  const today = dayOf(at);
  let lo = at;
  let hi = at + DAY_SEARCH_MS;
  if (dayOf(hi) === today) return hi;
  while (hi - lo > 1) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (dayOf(mid) === today) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** The bucket and weekday of `at` (UTC ms) in `zone`. */
export function localBucket(at: number, zone: string): LocalBucket {
  const parts: Record<string, string> = {};
  for (const part of formatterFor(zone).formatToParts(new Date(at))) parts[part.type] = part.value;
  const { year = '', month = '', day = '', hour = '', weekday = '' } = parts;
  return { bucket: `${year}-${month}-${day}T${hour}`, weekday: WEEKDAYS[weekday] ?? 0 };
}
