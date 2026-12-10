/**
 * Turns common 5-field cron expressions into a short sentence ("Weekdays at 9:00 AM").
 * Sentences come from the agents i18n namespace (`cron.*`); clock times and weekday names
 * come from Intl so they follow the locale.
 */

export type Translate = (key: string, options?: Record<string, unknown>) => string;

const FIELD = /^(\*|\*\/\d+|\d+(-\d+)?(,\d+(-\d+)?)*)$/;
const RANGES: [number, number][] = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
];

/** True when the expression has five fields and every number is in range. */
export function isValidCron(cron: string): boolean {
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) return false;
  return fields.every((field, index) => {
    if (!FIELD.test(field)) return false;
    const [min, max] = RANGES[index]!;
    const numbers = field.match(/\d+/g)?.map(Number) ?? [];
    if (field.startsWith('*/')) return numbers[0]! > 0 && numbers[0]! <= max;
    return numbers.every((n) => n >= min && n <= max);
  });
}

const isNumber = (field: string) => /^\d+$/.test(field);

/** 2024-01-07 is a Sunday, so index 0..6 maps to Sunday..Saturday. */
function weekdayName(day: number, locale: string): string {
  const date = new Date(Date.UTC(2024, 0, 7 + (day % 7), 12));
  return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(date);
}

export function formatClock(hour: number, minute: number, locale: string): string {
  const date = new Date(Date.UTC(2024, 0, 1, hour, minute));
  return new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(date);
}

function expandDays(field: string): number[] | null {
  const days = new Set<number>();
  for (const part of field.split(',')) {
    const [from, to] = part.split('-').map(Number);
    if (from === undefined || Number.isNaN(from)) return null;
    const end = to ?? from;
    for (let d = from; d <= end; d++) days.add(d % 7);
  }
  return [...days].sort((a, b) => a - b);
}

/** Describes a cron expression, or returns the "custom" / "invalid" sentence. */
export function describeCron(cron: string, t: Translate, locale: string): string {
  const sentence = sentenceFor(cron, t, locale);
  return sentence.charAt(0).toLocaleUpperCase(locale) + sentence.slice(1);
}

function sentenceFor(cron: string, t: Translate, locale: string): string {
  if (!isValidCron(cron)) return t('cron.invalid');
  const [minute, hour, dayOfMonth, month, dayOfWeek] = cron.trim().split(/\s+/) as [
    string,
    string,
    string,
    string,
    string,
  ];
  if (month !== '*') return t('cron.custom');

  const anyDay = dayOfMonth === '*' && dayOfWeek === '*';

  if (anyDay && hour === '*') {
    if (minute === '*') return t('cron.everyMinute');
    if (minute.startsWith('*/')) return t('cron.everyNMinutes', { count: Number(minute.slice(2)) });
    if (isNumber(minute)) {
      return Number(minute) === 0
        ? t('cron.hourly')
        : t('cron.hourlyAt', { minute: minute.padStart(2, '0') });
    }
    return t('cron.custom');
  }

  if (anyDay && hour.startsWith('*/') && isNumber(minute)) {
    return t('cron.everyNHours', { count: Number(hour.slice(2)) });
  }

  if (!isNumber(minute) || !isNumber(hour)) return t('cron.custom');
  const time = formatClock(Number(hour), Number(minute), locale);

  if (anyDay) return t('cron.daily', { time });

  if (dayOfMonth === '*') {
    const days = expandDays(dayOfWeek);
    if (!days) return t('cron.custom');
    const key = days.join(',');
    if (key === '1,2,3,4,5') return t('cron.weekdays', { time });
    if (key === '0,6') return t('cron.weekends', { time });
    if (days.length === 7) return t('cron.daily', { time });
    if (days.length === 1) {
      const day = days[0]!;
      return t('cron.weekly', {
        time,
        day: weekdayName(day, locale),
        context: day === 0 || day === 6 ? 'weekend' : undefined,
      });
    }
    const names = days.map((day) => weekdayName(day, locale));
    const list = new Intl.ListFormat(locale, { type: 'conjunction' }).format(names);
    return t('cron.days', { time, days: list });
  }

  if (dayOfWeek === '*' && isNumber(dayOfMonth)) {
    return t('cron.monthly', { time, day: Number(dayOfMonth) });
  }
  return t('cron.custom');
}

/** Ready-made schedules offered in the routine dialog. */
export const cronPresets = [
  { id: 'hourly', cron: '0 * * * *' },
  { id: 'daily', cron: '0 9 * * *' },
  { id: 'weekdays', cron: '0 9 * * 1-5' },
  { id: 'weekly', cron: '0 9 * * 1' },
  { id: 'monthly', cron: '0 9 1 * *' },
] as const;
