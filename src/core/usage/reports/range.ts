import type { REPORT_RANGES } from '@koda/contracts/entities/reports';
import { localBucket } from '../buckets';

/** The buckets of a report and their first instants (L21 §5.6). */

export type ReportRange = (typeof REPORT_RANGES)[number];

export interface Period {
  /** `YYYY-MM-DDTHH` for `24h`, else `YYYY-MM-DD`. Oldest first, each one once. */
  buckets: string[];
  /** The first and the last hour, both included. */
  from: string;
  to: string;
}

const HOUR = 3_600_000;
const HALF_HOUR = HOUR / 2;
const DAY = 24 * HOUR;
const DAYS = { '7d': 7, '30d': 30, '90d': 90 } as const;

const offsets = new Map<string, Intl.DateTimeFormat>();

/** Milliseconds that the local clock is ahead of UTC at `at`. */
function offsetAt(at: number, zone: string): number {
  let format = offsets.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' });
    offsets.set(zone, format);
  }
  const name = format.formatToParts(at).find((part) => part.type === 'timeZoneName')?.value ?? '';
  const [, sign, hours, minutes] = /([+-])(\d{2}):(\d{2})/.exec(name) ?? [];
  if (!sign) return 0;
  return (sign === '-' ? -1 : 1) * (Number(hours) * HOUR + Number(minutes) * 60_000);
}

/**
 * The first instant of a local day or hour. A day can start at 01:00, and an hour can come twice.
 * Null for an hour that the clock skips.
 */
export function startOf(bucket: string, zone: string): number | null {
  const wall = Date.parse(bucket.length === 10 ? `${bucket}T00:00:00Z` : `${bucket}:00:00Z`);
  const starts = [wall - DAY, wall + DAY]
    .map((near) => wall - offsetAt(near, zone))
    .filter((at) => localBucket(at, zone).bucket.startsWith(bucket));
  return starts.length > 0 ? Math.min(...starts) : null;
}

/** `date` with the days added, as calendar dates. A day of 23 or 25 hours counts once. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

/** `YYYY-MM-DDTHH:mm:ss±hh:mm`. */
export function localIso(at: number, zone: string): string {
  const offset = offsetAt(at, zone);
  const size = new Date(Math.abs(offset)).toISOString().slice(11, 16);
  return `${new Date(at + offset).toISOString().slice(0, 19)}${offset < 0 ? '-' : '+'}${size}`;
}

function period(buckets: string[]): Period {
  const [first = ''] = buckets;
  const last = buckets.at(-1) ?? first;
  return first.length === 10
    ? { buckets, from: `${first}T00`, to: `${last}T23` }
    : { buckets, from: first, to: last };
}

/** Half steps, because a zone may move its clock by half an hour. */
function hoursBack(at: number, zone: string, enough: (found: string[], at: number) => boolean) {
  const found: string[] = [];
  for (let t = at; !enough(found, t); t -= HALF_HOUR) {
    const { bucket } = localBucket(t, zone);
    if (found[0] !== bucket) found.unshift(bucket);
  }
  return found;
}

/** The buckets of a range and the same number before them. */
export function periodsOf(range: ReportRange, now: number, zone: string) {
  const current = localBucket(now, zone).bucket;
  if (range === '24h') {
    const first = now - 23 * HOUR;
    const buckets = hoursBack(now, zone, (_, t) => t < first);
    const [oldest = current] = buckets;
    const before = hoursBack(first, zone, (found) => found.length > buckets.length).filter(
      (bucket) => bucket < oldest,
    );
    return { current: period(buckets), previous: period(before.slice(-buckets.length)) };
  }
  const days = DAYS[range];
  const today = current.slice(0, 10);
  const back = (offset: number) =>
    period(Array.from({ length: days }, (_, i) => addDays(today, i - offset - days + 1)));
  return { current: back(0), previous: back(days) };
}
