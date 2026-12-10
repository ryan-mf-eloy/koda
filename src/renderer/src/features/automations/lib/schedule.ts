import type { TFunction } from 'i18next';

export type SchedulePreset = 'hourly' | 'daily' | 'weekdays' | 'weekly' | 'custom';

export const schedulePresets: SchedulePreset[] = [
  'hourly',
  'daily',
  'weekdays',
  'weekly',
  'custom',
];

/** A schedule as the form edits it. Days are 0 (Sunday) – 6 (Saturday). */
export interface ScheduleSpec {
  preset: SchedulePreset;
  hour: number;
  minute: number;
  days: number[];
  /** IANA zone, e.g. `America/Sao_Paulo`. */
  timezone: string;
}

export const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

/** Zones offered in the picker, with the city shown in sentences. */
export const timezones: { id: string; city: string }[] = [
  { id: 'America/Sao_Paulo', city: 'São Paulo' },
  { id: 'America/New_York', city: 'New York' },
  { id: 'America/Los_Angeles', city: 'Los Angeles' },
  { id: 'Europe/London', city: 'London' },
  { id: 'Europe/Lisbon', city: 'Lisbon' },
  { id: 'Europe/Berlin', city: 'Berlin' },
  { id: 'Asia/Tokyo', city: 'Tokyo' },
  { id: 'UTC', city: 'UTC' },
];

export function timezoneCity(id: string): string {
  return timezones.find((zone) => zone.id === id)?.city ?? id.split('/').pop()!.replace(/_/g, ' ');
}

const WEEKDAYS = [1, 2, 3, 4, 5];

const sortDays = (days: number[]) => [...new Set(days)].sort((a, b) => a - b);

/** Reads the 5-field cron strings Koda writes. Anything else falls back to weekdays 9:00. */
export function parseCron(cron: string, timezone = DEFAULT_TIMEZONE): ScheduleSpec {
  const [m = '0', h = '*', dom = '*', mon = '*', dow = '*'] = cron.trim().split(/\s+/);
  const minute = Number(m);
  const hour = Number(h);
  const fallback: ScheduleSpec = {
    preset: 'weekdays',
    hour: 9,
    minute: 0,
    days: WEEKDAYS,
    timezone,
  };
  if (!Number.isInteger(minute) || dom !== '*' || mon !== '*') return fallback;
  if (h === '*') return { preset: 'hourly', hour: 9, minute, days: [], timezone };
  if (!Number.isInteger(hour)) return fallback;
  if (dow === '*') return { preset: 'daily', hour, minute, days: [], timezone };
  if (dow === '1-5') return { preset: 'weekdays', hour, minute, days: WEEKDAYS, timezone };
  const days = dow.split(',').map(Number);
  if (days.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) return fallback;
  if (days.length === 1) return { preset: 'weekly', hour, minute, days, timezone };
  return { preset: 'custom', hour, minute, days: sortDays(days), timezone };
}

export function toCron(spec: ScheduleSpec): string {
  const { minute, hour } = spec;
  switch (spec.preset) {
    case 'hourly':
      return `${minute} * * * *`;
    case 'daily':
      return `${minute} ${hour} * * *`;
    case 'weekdays':
      return `${minute} ${hour} * * 1-5`;
    case 'weekly':
      return `${minute} ${hour} * * ${spec.days[0] ?? 1}`;
    case 'custom':
      return `${minute} ${hour} * * ${sortDays(spec.days).join(',') || '*'}`;
  }
}

/** Days the schedule fires on (all seven for hourly/daily). */
export function activeDays(spec: ScheduleSpec): number[] {
  if (spec.preset === 'hourly' || spec.preset === 'daily') return [0, 1, 2, 3, 4, 5, 6];
  if (spec.preset === 'weekdays') return WEEKDAYS;
  if (spec.preset === 'weekly') return spec.days.slice(0, 1);
  return sortDays(spec.days);
}

/** Next time the schedule fires strictly after `from` (local clock). */
export function nextRun(spec: ScheduleSpec, from: Date): Date | undefined {
  if (spec.preset === 'hourly') {
    const next = new Date(from);
    next.setSeconds(0, 0);
    next.setMinutes(spec.minute);
    if (next.getTime() <= from.getTime()) next.setHours(next.getHours() + 1);
    return next;
  }
  const days = activeDays(spec);
  if (days.length === 0) return undefined;
  for (let offset = 0; offset <= 7; offset++) {
    const candidate = new Date(from);
    candidate.setDate(candidate.getDate() + offset);
    candidate.setHours(spec.hour, spec.minute, 0, 0);
    if (candidate.getTime() > from.getTime() && days.includes(candidate.getDay())) return candidate;
  }
  return undefined;
}

/** Half-hour choices for a time picker, in minutes since midnight, plus `current` if it falls between. */
export function timeSlots(current?: number): number[] {
  const slots = Array.from({ length: 48 }, (_, index) => index * 30);
  if (current !== undefined && !slots.includes(current)) slots.push(current);
  return slots.sort((a, b) => a - b);
}

/** The next `count` fire times after `from`. */
export function nextRuns(spec: ScheduleSpec, from: Date, count: number): Date[] {
  const out: Date[] = [];
  let cursor = from;
  while (out.length < count) {
    const next = nextRun(spec, cursor);
    if (!next) break;
    out.push(next);
    cursor = next;
  }
  return out;
}

export function formatClock(hour: number, minute: number, locale: string): string {
  const date = new Date(2026, 0, 5, hour, minute);
  // 24-hour locales read "09:00"; 12-hour ones "9:00 AM".
  const cycle = new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hourCycle;
  const hourStyle = cycle === 'h23' || cycle === 'h24' ? '2-digit' : 'numeric';
  return new Intl.DateTimeFormat(locale, { hour: hourStyle, minute: '2-digit' }).format(date);
}

/** Localized weekday name; 2026-01-04 was a Sunday. */
export function weekdayName(day: number, locale: string, width: 'long' | 'short' = 'long'): string {
  return new Intl.DateTimeFormat(locale, { weekday: width }).format(new Date(2026, 0, 4 + day));
}

function dayList(days: number[], locale: string): string {
  const names = sortDays(days).map((day) => weekdayName(day, locale, 'short'));
  return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(names);
}

/**
 * Full sentence echoed under the schedule form, e.g.
 * "Runs on weekdays at 9:00 AM (São Paulo)".
 */
export function describeSchedule(spec: ScheduleSpec, t: TFunction, locale: string): string {
  const time = formatClock(spec.hour, spec.minute, locale);
  const zone = timezoneCity(spec.timezone);
  switch (spec.preset) {
    case 'hourly':
      return t('automations:sentence.hourly', { minute: String(spec.minute).padStart(2, '0') });
    case 'daily':
      return t('automations:sentence.daily', { time, zone });
    case 'weekdays':
      return t('automations:sentence.weekdays', { time, zone });
    case 'weekly':
      return t('automations:sentence.weekly', {
        day: weekdayName(spec.days[0] ?? 1, locale),
        time,
        zone,
      });
    case 'custom':
      if (spec.days.length === 0) return t('automations:sentence.noDays');
      return t('automations:sentence.custom', { days: dayList(spec.days, locale), time, zone });
  }
}

/** Short trigger chip, e.g. "Weekdays 9:00 AM". */
export function scheduleChip(spec: ScheduleSpec, t: TFunction, locale: string): string {
  const time = formatClock(spec.hour, spec.minute, locale);
  switch (spec.preset) {
    case 'hourly':
      return t('automations:chip.hourly', { minute: String(spec.minute).padStart(2, '0') });
    case 'daily':
      return t('automations:chip.daily', { time });
    case 'weekdays':
      return t('automations:chip.weekdays', { time });
    case 'weekly':
      return t('automations:chip.weekly', {
        day: weekdayName(spec.days[0] ?? 1, locale, 'short'),
        time,
      });
    case 'custom':
      return t('automations:chip.custom', {
        days: sortDays(spec.days)
          .map((day) => weekdayName(day, locale, 'short'))
          .join(', '),
        time,
      });
  }
}
