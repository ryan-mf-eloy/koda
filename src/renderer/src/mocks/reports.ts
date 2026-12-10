import type { ReportRange, UsageReport } from '@/domain';

/** Owned by features/reports. */
export function buildUsageReport(range: ReportRange): UsageReport {
  return {
    range,
    totals: {
      tokens: 0,
      costUsd: 0,
      requests: 0,
      activeAgents: 0,
      cacheHitRate: 0,
      trend: { tokens: 0, costUsd: 0, requests: 0 },
    },
    series: [],
    byModel: [],
    byAgent: [],
    byProject: [],
    activityHeatmap: [],
    sessions: [],
    budget: { monthlyLimitUsd: 0, spentUsd: 0, projectedUsd: 0 },
  };
}
