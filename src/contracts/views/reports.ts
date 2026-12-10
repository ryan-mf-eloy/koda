import type { ID, ISODate } from './common';
import type { ProviderBrand } from './platform';

export type ReportRange = '24h' | '7d' | '30d' | '90d';

export interface UsagePoint {
  date: ISODate;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  costUsd: number;
  requests: number;
  /** `costUsd` split by provider id (API-price estimate). Sums to `costUsd`. */
  costByProvider: Record<ID, number>;
}

/**
 * How one provider was paid for in the range: a subscription plan (fixed price, usage limits)
 * and/or pay-as-you-go API spend. `costUsd` is the API-price estimate of everything it ran.
 */
export interface ProviderUsageRow {
  id: ID;
  brand: ProviderBrand;
  label: string;
  /** Subscription, when work runs through one. */
  plan?: {
    name: string;
    /** List price per month. */
    monthlyUsd: number;
    /** The plan's price prorated to the range. */
    costUsd: number;
    /** 0–1 of the tightest usage limit right now. */
    used: number;
    /** Name of that limit ("Weekly", "5h"…). */
    limitLabel?: string;
  };
  /** Billed through an API key in the range. */
  apiCostUsd: number;
  /** Runs on the user's own machine: no bill. */
  local?: boolean;
  /** API-price estimate of all its work, plan included. */
  costUsd: number;
  tokens: number;
  /** 0–1 share of the report's estimated cost. */
  share: number;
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
  byProvider: ProviderUsageRow[];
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
