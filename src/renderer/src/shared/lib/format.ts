/** Locale-aware formatters. Keep every number/date shown in the UI going through here. */
import { i18n } from '@/shared/i18n';

/** 950 → "950", 1799 → "1.8k" ("1,8k" in pt-BR), 2_400_000 → "2.4M". */
export function formatTokens(value: number, locale = 'en'): string {
  if (value >= 1_000_000) return `${compact(value / 1_000_000, locale)}M`;
  if (value >= 1_000) return `${compact(value / 1_000, locale)}k`;
  return String(Math.round(value));
}

export function formatCost(usd: number, locale = 'en'): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    // Two decimals everywhere so columns line up; a third only for sub-cent amounts.
    maximumFractionDigits: usd > 0 && usd < 0.01 ? 3 : 2,
  }).format(usd);
}

/**
 * An amount that may be unknown or a part of the cost (L21 §5.3): "—" when nothing has a price,
 * `≥` when some calls have none, `~` when some usage is an estimate. Never zero for unknown.
 */
export function formatMoney(
  usd: number | null | undefined,
  { partial = false, estimated = false }: { partial?: boolean; estimated?: boolean } = {},
  locale = 'en',
): string {
  if (usd === null || usd === undefined) return '—';
  return `${partial ? '≥ ' : estimated ? '~' : ''}${formatCost(usd, locale)}`;
}

/** Digits without grouping, for a field: 1500.5 → "1500.5", "1500,5" in pt-BR. */
export function formatAmount(value: number, locale = 'en'): string {
  return new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 6 }).format(
    value,
  );
}

/**
 * An amount as a person types it in their language: "1,500.50" in English and "1.500,50" in
 * Portuguese are 1500.5. Anything else is NaN, because a wrong guess changes the amount.
 */
export function parseAmount(text: string, locale = 'en'): number {
  const comma = formatAmount(0.5, locale).includes(',');
  const [group, decimal] = comma ? ['.', ','] : [',', '.'];
  const typed = new RegExp(`^(\\d+|\\d{1,3}(\\${group}\\d{3})+)(\\${decimal}\\d*)?$`);
  if (!typed.test(text.trim())) return Number.NaN;
  return Number(text.trim().replaceAll(group, '').replace(decimal, '.'));
}

/** Axis labels for money: whole amounts drop the cents ("$50"), the rest keep two ("$0.50"). */
export function formatCostTick(usd: number, locale = 'en'): string {
  const digits = Number.isInteger(usd) ? 0 : 2;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(usd);
}

export function formatPercent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

/** 95 → "1m 35s", 5400 → "1h 30m", 200000 → "2d 7h". */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m}m ${s % 60}s` : `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
}

/**
 * Compact relative time for lists: "now", "6m", "3h", "2d", then a short date. Portuguese spells
 * it "há 6 min", "há 3 h", "há 2 d", because a bare "15h" reads as a time of day there.
 */
export function formatRelative(iso: string, now: Date = new Date(), locale = 'en'): string {
  const seconds = (now.getTime() - new Date(iso).getTime()) / 1000;
  const pt = locale.startsWith('pt');
  if (seconds < 45) return pt ? 'agora' : 'now';
  if (seconds < 3600) {
    const minutes = Math.round(seconds / 60);
    return pt ? `há ${minutes} min` : `${minutes}m`;
  }
  if (seconds < 86_400) {
    const hours = Math.round(seconds / 3600);
    return pt ? `há ${hours} h` : `${hours}h`;
  }
  if (seconds < 7 * 86_400) {
    const days = Math.round(seconds / 86_400);
    return pt ? `há ${days} d` : `${days}d`;
  }
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(new Date(iso));
}

export function formatTime(iso: string, locale = 'en'): string {
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(
    new Date(iso),
  );
}

/** The time, with its day when that is not today: "9:12 AM", then "Dec 26, 9:12 AM". */
export function formatMoment(iso: string, now: Date, locale = 'en'): string {
  const at = new Date(iso);
  if (at.toDateString() === now.toDateString()) return formatTime(iso, locale);
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
  }).format(at);
}

export function formatBytes(bytes: number, locale: string = i18n.language ?? 'en'): string {
  if (bytes >= 1024 ** 3) return `${compact(bytes / 1024 ** 3, locale)} GB`;
  if (bytes >= 1024 ** 2) return `${compact(bytes / 1024 ** 2, locale)} MB`;
  if (bytes >= 1024) return `${compact(bytes / 1024, locale)} KB`;
  return `${bytes} B`;
}

/** One decimal below 100 (dropped when zero), whole numbers above, in the locale's notation. */
function compact(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: value >= 100 ? 0 : 1,
    useGrouping: false,
  }).format(value);
}
