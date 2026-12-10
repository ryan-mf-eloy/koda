import type { TFunction } from 'i18next';
import type { Automation, AutomationRun } from '@/domain';

const finished = (runs: AutomationRun[]) =>
  runs.filter((run) => run.status === 'success' || run.status === 'failed');

/** Share of finished runs that succeeded (skipped and running runs don't count). */
export function successRate(runs: AutomationRun[]): number | undefined {
  const done = finished(runs);
  if (done.length === 0) return undefined;
  return done.filter((run) => run.status === 'success').length / done.length;
}

export function averageDuration(runs: AutomationRun[]): number | undefined {
  const done = finished(runs);
  if (done.length === 0) return undefined;
  return done.reduce((sum, run) => sum + run.durationSeconds, 0) / done.length;
}

export function averageCost(runs: AutomationRun[]): number | undefined {
  const done = finished(runs);
  if (done.length === 0) return undefined;
  return done.reduce((sum, run) => sum + run.costUsd, 0) / done.length;
}

const WEEK = 7 * 24 * 3600 * 1000;

export function runsSince(automations: Automation[], since: Date): AutomationRun[] {
  return automations.flatMap((automation) =>
    automation.runs.filter((run) => new Date(run.startedAt).getTime() >= since.getTime()),
  );
}

export interface OverviewStats {
  active: number;
  runsThisWeek: number;
  /** Over the last 7 days; undefined when nothing finished. */
  successRate: number | undefined;
}

export function overview(automations: Automation[], now: Date = new Date()): OverviewStats {
  const week = runsSince(automations, new Date(now.getTime() - WEEK));
  return {
    active: automations.filter((automation) => automation.enabled).length,
    runsThisWeek: week.length,
    successRate: successRate(week),
  };
}

/** The newest `count` runs, oldest first — the order a sparkline reads. */
export function recentRuns(runs: AutomationRun[], count = 14): AutomationRun[] {
  return [...runs]
    .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
    .slice(0, count)
    .reverse();
}

/** Compact distance to a future time: "now", "25m", "19h", "3d". */
export function compactUntil(iso: string, now: Date = new Date()): string | null {
  const minutes = Math.round((new Date(iso).getTime() - now.getTime()) / 60_000);
  if (minutes < 1) return null;
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

/** "in 19h" / "em 19h"; "now" when due. */
export function formatNextRun(iso: string, t: TFunction, now: Date = new Date()): string {
  const value = compactUntil(iso, now);
  return value ? t('automations:nextRun.in', { value }) : t('automations:nextRun.now');
}
