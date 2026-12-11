import type { Provider } from '@/domain';
import { knownWindows, type KnownUsageWindow } from '@/shared/models';

export type UsageTone = 'neutral' | 'warning' | 'danger';

export const WARN_AT = 0.8;
export const CRITICAL_AT = 0.95;

/** Neutral below 80% used, warning from 80%, danger from 95%. */
export function usageTone(used: number): UsageTone {
  if (used >= CRITICAL_AT) return 'danger';
  if (used >= WARN_AT) return 'warning';
  return 'neutral';
}

const rank: Record<UsageTone, number> = { neutral: 0, warning: 1, danger: 2 };

/** The louder of several tones. */
export function worstTone(tones: UsageTone[]): UsageTone {
  return tones.reduce<UsageTone>(
    (worst, tone) => (rank[tone] > rank[worst] ? tone : worst),
    'neutral',
  );
}

/** Windows sorted tightest (most used) first; ties reset sooner first. */
export function byTightest(windows: KnownUsageWindow[]): KnownUsageWindow[] {
  return [...windows].sort((a, b) => b.used - a.used || a.resetsInSeconds - b.resetsInSeconds);
}

export function tightestWindow(windows: KnownUsageWindow[]): KnownUsageWindow | undefined {
  return byTightest(windows)[0];
}

/** The ratio to print: used, or what is left. */
export function displayRatio(used: number, mode: 'used' | 'remaining'): number {
  const clamped = Math.min(1, Math.max(0, used));
  return mode === 'used' ? clamped : 1 - clamped;
}

/** Connected providers that report usage windows, most constrained first. */
export function usageProviders(providers: Provider[]): Provider[] {
  return providers
    .filter(
      (provider) => provider.status === 'connected' && knownWindows(provider.usage).length > 0,
    )
    .sort(
      (a, b) =>
        (tightestWindow(knownWindows(b.usage))?.used ?? 0) -
        (tightestWindow(knownWindows(a.usage))?.used ?? 0),
    );
}
