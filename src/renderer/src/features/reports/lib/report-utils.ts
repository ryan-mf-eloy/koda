import type {
  ReportRange,
  SessionUsageRow,
  UsageBreakdownRow,
  UsagePoint,
  UsageReport,
} from '@/domain';
import { seededRandom } from '@/design-system/mascots';

export type UsageMetric = 'tokens' | 'cost' | 'requests';

export interface ReportFilters {
  agentId?: string;
  modelId?: string;
  projectId?: string;
}

export const reportRanges: ReportRange[] = ['24h', '7d', '30d', '90d'];

export const pointTokens = (p: UsagePoint) => p.inputTokens + p.outputTokens + p.cachedTokens;

export function metricValue(p: UsagePoint, metric: UsageMetric): number {
  if (metric === 'cost') return p.costUsd;
  if (metric === 'requests') return p.requests;
  return pointTokens(p);
}

/** Share of total tokens that a filter keeps (1 when the filter is unset, 0 when unknown). */
function factorFor(rows: UsageBreakdownRow[], id: string | undefined, total: number): number {
  if (!id) return 1;
  const row = rows.find((r) => r.id === id);
  return row && total > 0 ? row.tokens / total : 0;
}

function scaleRows(rows: UsageBreakdownRow[], factor: number): UsageBreakdownRow[] {
  return rows
    .map((row) => ({
      ...row,
      tokens: Math.round(row.tokens * factor),
      costUsd: row.costUsd * factor,
      requests: Math.round(row.requests * factor),
    }))
    .filter((row) => row.tokens > 0 || factor === 1);
}

/** Rows of the filtered dimension: only the chosen row, scaled by the *other* filters. */
function only(rows: UsageBreakdownRow[], id: string | undefined, factor: number, others: number) {
  if (!id) return scaleRows(rows, factor);
  return scaleRows(
    rows.filter((row) => row.id === id).map((row) => ({ ...row, share: 1 })),
    others,
  );
}

/**
 * Narrows a report to one agent / model / project. The mock data is not cross-dimensional, so
 * the other dimensions are scaled by the selected row's share of tokens — believable, and
 * consistent across every chart and table.
 */
export function applyFilters(report: UsageReport, filters: ReportFilters): UsageReport {
  const total = report.totals.tokens;
  const fa = factorFor(report.byAgent, filters.agentId, total);
  const fm = factorFor(report.byModel, filters.modelId, total);
  const fp = factorFor(report.byProject, filters.projectId, total);
  const factor = fa * fm * fp;
  if (factor === 1) return report;

  const scale = (n: number) => n * factor;
  return {
    ...report,
    totals: {
      ...report.totals,
      tokens: Math.round(scale(report.totals.tokens)),
      costUsd: scale(report.totals.costUsd),
      requests: Math.round(scale(report.totals.requests)),
      activeAgents: factor === 0 ? 0 : filters.agentId ? 1 : report.totals.activeAgents,
    },
    series: report.series.map((p) => ({
      ...p,
      inputTokens: Math.round(scale(p.inputTokens)),
      outputTokens: Math.round(scale(p.outputTokens)),
      cachedTokens: Math.round(scale(p.cachedTokens)),
      costUsd: scale(p.costUsd),
      requests: Math.round(scale(p.requests)),
      costByProvider: Object.fromEntries(
        Object.entries(p.costByProvider).map(([id, cost]) => [id, scale(cost)]),
      ),
    })),
    byProvider: report.byProvider
      .map((row) => ({
        ...row,
        costUsd: scale(row.costUsd),
        apiCostUsd: scale(row.apiCostUsd),
        tokens: Math.round(scale(row.tokens)),
      }))
      .filter((row) => row.tokens > 0),
    byAgent: only(report.byAgent, filters.agentId, factor, fm * fp),
    byModel: only(report.byModel, filters.modelId, factor, fa * fp),
    byProject: only(report.byProject, filters.projectId, factor, fa * fm),
    activityHeatmap: report.activityHeatmap.map((row) => row.map((v) => (factor === 0 ? 0 : v))),
    sessions: report.sessions.filter(
      (s) =>
        factor > 0 &&
        (!filters.agentId || s.agentId === filters.agentId) &&
        (!filters.modelId || s.modelId === filters.modelId),
    ),
  };
}

export function isEmptyReport(report: UsageReport): boolean {
  return report.totals.tokens <= 0;
}

export function activeFilterCount(filters: ReportFilters): number {
  return [filters.agentId, filters.modelId, filters.projectId].filter(Boolean).length;
}

/** Axis label for a point: hour for 24h, short date otherwise. */
export function pointLabel(iso: string, range: ReportRange, locale: string): string {
  const date = new Date(iso);
  if (range === '24h') return new Intl.DateTimeFormat(locale, { hour: 'numeric' }).format(date);
  // Keep only the day and month parts so labels stay short in every locale
  // ("Nov 11", and "11 nov." instead of "11 de nov." in pt-BR).
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' })
    .formatToParts(date)
    .filter((part) => part.type === 'day' || part.type === 'month')
    .map((part) => part.value)
    .join(' ');
}

/** Buckets for a sparkline: at most `buckets` sums of the metric. */
export function sparkValues(series: UsagePoint[], pick: (p: UsagePoint) => number, buckets = 14) {
  if (series.length <= buckets) return series.map(pick);
  const size = series.length / buckets;
  return Array.from({ length: buckets }, (_, i) =>
    series.slice(Math.floor(i * size), Math.floor((i + 1) * size)).reduce((t, p) => t + pick(p), 0),
  );
}

export function filterSessions(
  sessions: SessionUsageRow[],
  query: string,
  status: SessionUsageRow['status'] | 'all',
): SessionUsageRow[] {
  const q = query.trim().toLowerCase();
  return sessions.filter(
    (s) => (status === 'all' || s.status === status) && (!q || s.title.toLowerCase().includes(q)),
  );
}

export function toCsv(report: UsageReport): string {
  const header = ['date', 'input_tokens', 'output_tokens', 'cached_tokens', 'requests', 'cost_usd'];
  const rows = report.series.map((p) =>
    [p.date, p.inputTokens, p.outputTokens, p.cachedTokens, p.requests, p.costUsd.toFixed(4)].join(
      ',',
    ),
  );
  return [header.join(','), ...rows].join('\n');
}

/** Token totals of a report split into input / output / cached. */
export function tokenSplit(report: UsageReport) {
  const input = report.series.reduce((t, p) => t + p.inputTokens, 0);
  const output = report.series.reduce((t, p) => t + p.outputTokens, 0);
  const cached = report.series.reduce((t, p) => t + p.cachedTokens, 0);
  const total = Math.max(1, input + output + cached);
  return { input: input / total, output: output / total, cached: cached / total };
}

/**
 * Daily (or hourly) values of one breakdown row: the report series scaled by the row's share,
 * with a small deterministic wobble so each row has its own shape.
 */
export function rowSeries(
  report: UsageReport,
  row: UsageBreakdownRow,
  metric: UsageMetric,
): number[] {
  const random = seededRandom(`${report.range}-${row.id}`);
  const share =
    metric === 'cost'
      ? row.costUsd / Math.max(1e-9, report.totals.costUsd)
      : metric === 'requests'
        ? row.requests / Math.max(1, report.totals.requests)
        : row.tokens / Math.max(1, report.totals.tokens);
  const wobble = report.series.map(() => 0.8 + random() * 0.4);
  const mean = wobble.reduce((a, b) => a + b, 0) / Math.max(1, wobble.length);
  return report.series.map((p, i) => metricValue(p, metric) * share * (wobble[i]! / mean));
}
