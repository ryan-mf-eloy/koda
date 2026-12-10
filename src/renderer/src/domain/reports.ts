import type { ID, ISODate } from './common';

export type ReportRange = '24h' | '7d' | '30d' | '90d';

export interface UsagePoint {
  date: ISODate;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  costUsd: number;
  requests: number;
}

export interface UsageBreakdownRow {
  id: ID;
  label: string;
  /** Extra identifier (model slug, agent role). */
  sublabel?: string;
  tokens: number;
  costUsd: number;
  requests: number;
  /** 0–1 share of total cost. */
  share: number;
  /** Change vs. previous period, e.g. 0.12 = +12%. */
  trend: number;
}

export interface SessionUsageRow {
  id: ID;
  title: string;
  agentId: ID;
  modelId: ID;
  startedAt: ISODate;
  durationSeconds: number;
  tokens: number;
  costUsd: number;
  status: 'completed' | 'running' | 'failed';
}

export interface UsageReport {
  range: ReportRange;
  totals: {
    tokens: number;
    costUsd: number;
    requests: number;
    activeAgents: number;
    cacheHitRate: number;
    trend: { tokens: number; costUsd: number; requests: number };
  };
  series: UsagePoint[];
  byModel: UsageBreakdownRow[];
  byAgent: UsageBreakdownRow[];
  byProject: UsageBreakdownRow[];
  /** 7 rows (weekdays) × 24 columns (hours), values 0–1. */
  activityHeatmap: number[][];
  sessions: SessionUsageRow[];
  budget: { monthlyLimitUsd: number; spentUsd: number; projectedUsd: number };
}

/** Live numbers shown in the bottom status bar. */
export interface StatusSnapshot {
  runningAgents: number;
  needsYou: number;
  todayTokens: number;
  todayCostUsd: number;
  branch?: string;
  ci?: 'passing' | 'failing' | 'pending';
  terminals: number;
  ports: { port: number; label: string }[];
  memoryBytes: number;
  hostsOnline: number;
  hostsTotal: number;
  sync: 'synced' | 'syncing' | 'offline';
  version: string;
}
