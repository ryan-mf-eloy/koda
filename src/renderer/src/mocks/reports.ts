import type {
  ProviderUsageRow,
  ReportRange,
  SessionUsageRow,
  UsageBreakdownRow,
  UsagePoint,
  UsageReport,
} from '@/domain';
import { agents } from './agents';
import { models, providers } from './providers';
import { ago } from './time';

/** Owned by features/reports. Deterministic: same range (and same day) → same report. */

/** mulberry32 seeded from a string, so every number is reproducible. */
function rng(seed: string): () => number {
  let state = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 0x01000193);
  state >>>= 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const jitter = (random: () => number, amount: number) => 1 + (random() - 0.5) * 2 * amount;

export const rangePoints: Record<ReportRange, number> = {
  '24h': 24,
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

/** Sunday-first, like Date#getDay(). Weekends are quiet, mid-week is busiest. */
const WEEKDAY = [0.28, 1, 1.08, 1.12, 1.06, 0.96, 0.34];
/** Share of a day's work per local hour. */
const HOURLY = [
  0.12, 0.08, 0.05, 0.04, 0.04, 0.06, 0.14, 0.3, 0.62, 0.92, 1, 0.96, 0.7, 0.84, 0.98, 1, 0.94,
  0.82, 0.62, 0.44, 0.38, 0.34, 0.26, 0.18,
];
const HOURLY_SUM = HOURLY.reduce((a, b) => a + b, 0);

/** Tokens on a weekday today; grows ~0.45% a day looking back. */
const DAILY_TOKENS = 9_400_000;
const TOKENS_PER_REQUEST = 14_200;
const SPLIT = { input: 0.5, output: 0.14, cached: 0.36 };
const CACHE_PRICE = 0.1;

const MODEL_WEIGHTS: Record<string, number> = {
  'claude-opus-5-5': 0.33,
  'claude-sonnet-5-5': 0.21,
  'claude-haiku-5-5': 0.08,
  'gpt-6-astra': 0.13,
  'gpt-6-mini': 0.09,
  'grok-4.7': 0.07,
  'qwen3-coder:32b': 0.09,
};

/** Agents' share of tokens, cost and requests (cost differs: Sage runs locally, Bolt is cheap). */
const AGENT_WEIGHTS: Record<string, [number, number, number]> = {
  nova: [0.15, 0.19, 0.12],
  rune: [0.3, 0.38, 0.24],
  echo: [0.12, 0.09, 0.1],
  juno: [0.13, 0.16, 0.11],
  pixel: [0.08, 0.08, 0.07],
  sage: [0.09, 0.005, 0.09],
  bolt: [0.13, 0.045, 0.27],
};

const PROJECTS: [string, string, number][] = [
  ['acme-web', 'acme/web', 0.61],
  ['acme-internal', 'acme/internal', 0.27],
  ['none', 'No project', 0.12],
];

function startOfDay(offsetDays: number): Date {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - offsetDays);
  return date;
}

/** Total tokens for the day `offset` days ago (0 = today). Seeded per calendar day. */
function dayTokens(offset: number): number {
  const date = startOfDay(offset);
  const random = rng(`day-${date.toDateString()}`);
  const growth = Math.max(0.35, 1 - offset * 0.0045);
  return DAILY_TOKENS * growth * WEEKDAY[date.getDay()]! * jitter(random, 0.14);
}

interface Prices {
  input: number;
  output: number;
}

function normalized(weights: Record<string, number>, random: () => number): [string, number][] {
  const entries = Object.entries(weights).map(([id, w]) => [id, w * jitter(random, 0.18)] as const);
  const sum = entries.reduce((total, [, w]) => total + w, 0);
  return entries.map(([id, w]) => [id, w / sum]);
}

function priceOf(modelId: string): Prices {
  const model = models.find((m) => m.id === modelId);
  return { input: model?.inputPricePerMTok ?? 0, output: model?.outputPricePerMTok ?? 0 };
}

function costOf(input: number, output: number, cached: number, prices: Prices): number {
  return (
    (input * prices.input + cached * prices.input * CACHE_PRICE + output * prices.output) / 1e6
  );
}

type RawPoint = Omit<UsagePoint, 'costByProvider'>;

function point(date: Date, tokens: number, blend: Prices, random: () => number): RawPoint {
  const cachedShare = SPLIT.cached * jitter(random, 0.1);
  const outputShare = SPLIT.output * jitter(random, 0.12);
  const inputTokens = Math.round(tokens * (1 - cachedShare - outputShare));
  const outputTokens = Math.round(tokens * outputShare);
  const cachedTokens = Math.round(tokens * cachedShare);
  return {
    date: date.toISOString(),
    inputTokens,
    outputTokens,
    cachedTokens,
    costUsd: costOf(inputTokens, outputTokens, cachedTokens, blend),
    requests: Math.round((tokens / TOKENS_PER_REQUEST) * jitter(random, 0.08)),
  };
}

/** `count` points ending now; `shift` periods back gives the previous period for trends. */
function buildSeries(range: ReportRange, blend: Prices, shift = 0): RawPoint[] {
  const count = rangePoints[range];
  const random = rng(`series-${range}-${shift}`);
  if (range === '24h') {
    const now = new Date();
    now.setMinutes(0, 0, 0);
    return Array.from({ length: count }, (_, i) => {
      const hoursBack = count - 1 - i + shift * count;
      const date = new Date(now.getTime() - hoursBack * 3_600_000);
      const midnight = new Date(date);
      midnight.setHours(0, 0, 0, 0);
      const day = Math.round((startOfDay(0).getTime() - midnight.getTime()) / 86_400_000);
      const share = HOURLY[date.getHours()]! / HOURLY_SUM;
      return point(date, dayTokens(day) * share * jitter(random, 0.2), blend, random);
    });
  }
  return Array.from({ length: count }, (_, i) => {
    const offset = count - 1 - i + shift * count;
    return point(startOfDay(offset), dayTokens(offset), blend, random);
  });
}

const sum = (points: RawPoint[], pick: (p: RawPoint) => number) =>
  points.reduce((total, p) => total + pick(p), 0);

const totalTokens = (p: RawPoint) => p.inputTokens + p.outputTokens + p.cachedTokens;

/**
 * How each provider is paid for. A plan has a fixed monthly price; `apiShare` is the part of its
 * work billed through an API key on top (CI jobs, scripts). Providers without a plan are all API.
 */
const SUBSCRIPTIONS: Record<string, { name: string; monthlyUsd: number; apiShare: number }> = {
  anthropic: { name: 'Max 20x', monthlyUsd: 200, apiShare: 0.14 },
  openai: { name: 'ChatGPT Plus', monthlyUsd: 20, apiShare: 0.62 },
};

const RANGE_DAYS: Record<ReportRange, number> = { '24h': 1, '7d': 7, '30d': 30, '90d': 90 };

/** Groups model rows by provider, with plan and API spend. Sorted by estimated cost. */
function providerRows(byModel: UsageBreakdownRow[], range: ReportRange): ProviderUsageRow[] {
  const totalCost = byModel.reduce((total, row) => total + row.costUsd, 0);
  const rows = providers.flatMap((provider): ProviderUsageRow[] => {
    const own = byModel.filter((row) =>
      models.some((m) => m.id === row.id && m.providerId === provider.id),
    );
    if (own.length === 0) return [];
    const costUsd = own.reduce((total, row) => total + row.costUsd, 0);
    const tokens = own.reduce((total, row) => total + row.tokens, 0);
    const local = provider.auth === 'local';
    const sub = SUBSCRIPTIONS[provider.id];
    const tightest = provider.usage
      .flatMap((w) => (w.used === null ? [] : [{ label: w.label, used: w.used }]))
      .sort((a, b) => b.used - a.used)[0];
    return [
      {
        id: provider.id,
        brand: provider.brand,
        label: provider.name,
        plan: sub
          ? {
              name: provider.plan?.name ?? sub.name,
              monthlyUsd: sub.monthlyUsd,
              costUsd: (sub.monthlyUsd * RANGE_DAYS[range]) / 30,
              used: tightest?.used ?? 0,
              limitLabel: tightest?.label,
            }
          : undefined,
        apiCostUsd: local ? 0 : costUsd * (sub ? sub.apiShare : 1),
        local: local || undefined,
        costUsd,
        tokens,
        share: totalCost > 0 ? costUsd / totalCost : 0,
      },
    ];
  });
  return rows.sort((a, b) => b.costUsd - a.costUsd);
}

/** Splits each point's cost across providers, jittered around their overall share. */
function withProviderCost(
  points: RawPoint[],
  rows: ProviderUsageRow[],
  random: () => number,
): UsagePoint[] {
  return points.map((p) => {
    const weights = rows.map((row) => row.share * jitter(random, 0.35));
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    const costByProvider = Object.fromEntries(
      rows.map((row, i) => [row.id, (p.costUsd * weights[i]!) / total]),
    );
    return { ...p, costByProvider };
  });
}

function trendOf(current: number, previous: number): number {
  return previous > 0 ? current / previous - 1 : 0;
}

function breakdownTrend(random: () => number): number {
  return Math.round((random() * 0.62 - 0.2) * 100) / 100;
}

function modelRows(weights: [string, number][], tokens: number, random: () => number) {
  const rows = weights.map(([id, w]) => {
    const model = models.find((m) => m.id === id);
    const t = tokens * w;
    const cost = costOf(t * SPLIT.input, t * SPLIT.output, t * SPLIT.cached, priceOf(id));
    return { id, label: model?.name ?? id, sublabel: model?.slug ?? id, tokens: t, cost };
  });
  const totalCost = rows.reduce((total, row) => total + row.cost, 0);
  return rows.map((row): UsageBreakdownRow => ({
    id: row.id,
    label: row.label,
    sublabel: row.sublabel,
    tokens: Math.round(row.tokens),
    costUsd: row.cost,
    requests: Math.round((row.tokens / TOKENS_PER_REQUEST) * jitter(random, 0.25)),
    share: totalCost > 0 ? row.cost / totalCost : 0,
    trend: breakdownTrend(random),
  }));
}

function shareRows(
  entries: { id: string; label: string; sublabel?: string; weights: [number, number, number] }[],
  totals: { tokens: number; costUsd: number; requests: number },
  random: () => number,
): UsageBreakdownRow[] {
  const jittered = entries.map((e) => e.weights.map((w) => w * jitter(random, 0.12)));
  const sums = [0, 1, 2].map((k) => jittered.reduce((total, w) => total + w[k]!, 0));
  return entries.map((entry, i) => {
    const [t, c, r] = [0, 1, 2].map((k) => jittered[i]![k]! / sums[k]!);
    return {
      id: entry.id,
      label: entry.label,
      sublabel: entry.sublabel,
      tokens: Math.round(totals.tokens * t!),
      costUsd: totals.costUsd * c!,
      requests: Math.round(totals.requests * r!),
      share: c!,
      trend: breakdownTrend(random),
    };
  });
}

function heatmap(range: ReportRange): number[][] {
  const random = rng(`heatmap-${range}`);
  // Rows Monday-first for display; WEEKDAY is Sunday-first.
  const rows = [1, 2, 3, 4, 5, 6, 0].map((day) =>
    HOURLY.map((h) => WEEKDAY[day]! * h * jitter(random, 0.3) * (random() < 0.04 ? 0 : 1)),
  );
  const max = Math.max(...rows.flat());
  return rows.map((row) => row.map((v) => Math.round((v / max) * 100) / 100));
}

const SESSIONS: [string, string, string][] = [
  ['Fix Safari pay button ignoring first tap', 'rune', 'claude-opus-5-5'],
  ['Review PR #412 — read pricing plans from config', 'juno', 'gpt-6-astra'],
  ['Watch pipeline e2e failure on acme/web', 'bolt', 'gpt-6-mini'],
  ['Plan Friday launch checklist', 'nova', 'claude-opus-5-5'],
  ['Research EU VAT rules for the promo', 'echo', 'grok-4.7'],
  ['Design empty state for the checkout cart', 'pixel', 'claude-sonnet-5-5'],
  ['Draft release notes for v2.8', 'sage', 'qwen3-coder:32b'],
  ['Add EU promo banner behind a flag', 'rune', 'claude-opus-5-5'],
  ['Triage new issues on acme/web', 'nova', 'claude-haiku-5-5'],
  ['Compare checkout conversion week over week', 'echo', 'claude-sonnet-5-5'],
  ['Review PR #88 on acme/internal', 'juno', 'gpt-6-astra'],
  ['Flaky test: checkout total rounding', 'bolt', 'gpt-6-mini'],
  ['Refactor pricing table component', 'rune', 'claude-sonnet-5-5'],
  ['Update API reference for /pricing', 'sage', 'qwen3-coder:32b'],
  ['Morning digest', 'nova', 'claude-haiku-5-5'],
  ['Icon set for promo badges', 'pixel', 'claude-sonnet-5-5'],
  ['Migrate coupon codes to new schema', 'rune', 'claude-opus-5-5'],
  ['Summarize customer feedback on pricing', 'echo', 'grok-4.7'],
  ['Retry failed deploy to staging', 'bolt', 'gpt-6-mini'],
  ['Write tests for the Safari tap fix', 'rune', 'claude-opus-5-5'],
  ['Check accessibility of the pricing page', 'juno', 'claude-sonnet-5-5'],
  ['Weekly cleanup of stale branches', 'bolt', 'gpt-6-mini'],
  ['Competitor pricing scan', 'echo', 'grok-4.7'],
  ['Onboarding copy for the EU promo', 'sage', 'qwen3-coder:32b'],
  ['Assign launch tasks to the team', 'nova', 'claude-opus-5-5'],
  ['Hotfix: currency symbol in invoices', 'rune', 'gpt-6-astra'],
];

const RANGE_MINUTES: Record<ReportRange, number> = {
  '24h': 24 * 60,
  '7d': 7 * 24 * 60,
  '30d': 30 * 24 * 60,
  '90d': 90 * 24 * 60,
};

/**
 * When each session in SESSIONS started, in hours ago. One timeline for every range,
 * so a session keeps its numbers when the range changes: 6 in 24h, 12 in 7d, 20 in 30d.
 */
const STARTED_HOURS_AGO = [
  0.1, 0.9, 3, 7, 12, 20, 30, 46, 70, 100, 130, 160, 220, 300, 380, 470, 560, 640, 700, 710, 1150,
  1400, 1650, 1850, 2000, 2100,
];

const allSessions: SessionUsageRow[] = (() => {
  const random = rng('sessions');
  return SESSIONS.map(([title, agentId, modelId], i) => {
    const tokens = Math.round(60_000 + random() ** 2 * 2_400_000);
    const p = priceOf(modelId);
    const status: SessionUsageRow['status'] =
      i < 2 ? 'running' : i === 4 || i === 11 || i === 18 ? 'failed' : 'completed';
    return {
      id: `session-${i + 1}`,
      title,
      agentId,
      modelId,
      startedAt: ago(Math.round((STARTED_HOURS_AGO[i] ?? i * 80) * 60)),
      durationSeconds: Math.round(120 + random() * 5_400 * (tokens / 1_200_000)),
      tokens,
      costUsd: costOf(tokens * SPLIT.input, tokens * SPLIT.output, tokens * SPLIT.cached, p),
      status,
    };
  });
})();

function sessions(range: ReportRange): SessionUsageRow[] {
  const span = RANGE_MINUTES[range];
  return allSessions.filter((_, i) => (STARTED_HOURS_AGO[i] ?? Infinity) * 60 <= span);
}

function budget(blend: Prices): UsageReport['budget'] {
  const today = new Date();
  const day = today.getDate();
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const random = rng(`budget-${today.getFullYear()}-${today.getMonth()}`);
  let spent = 0;
  for (let offset = 0; offset < day; offset++) {
    const p = point(startOfDay(offset), dayTokens(offset), blend, random);
    spent += p.costUsd * (offset === 0 ? today.getHours() / 24 + 0.2 : 1);
  }
  const projected = (spent / Math.max(1, day - 0.6)) * daysInMonth;
  // A round limit the projection overshoots by a few percent: worth a look, not alarming.
  const limit = Math.max(100, Math.round((projected * 0.95) / 50) * 50);
  return { monthlyLimitUsd: limit, spentUsd: spent, projectedUsd: projected };
}

export function buildUsageReport(range: ReportRange): UsageReport {
  const random = rng(`report-${range}`);
  const modelWeights = normalized(MODEL_WEIGHTS, random);
  const blend = modelWeights.reduce<Prices>(
    (acc, [id, w]) => {
      const p = priceOf(id);
      return { input: acc.input + p.input * w, output: acc.output + p.output * w };
    },
    { input: 0, output: 0 },
  );

  const rawSeries = buildSeries(range, blend);
  const previous = buildSeries(range, blend, 1);
  const tokens = sum(rawSeries, totalTokens);
  const costUsd = sum(rawSeries, (p) => p.costUsd);
  const requests = sum(rawSeries, (p) => p.requests);
  const cached = sum(rawSeries, (p) => p.cachedTokens);
  const input = sum(rawSeries, (p) => p.inputTokens);

  // Rescale model costs so the breakdown adds up exactly to the series total.
  const rawModels = modelRows(modelWeights, tokens, random);
  const modelCost = rawModels.reduce((total, row) => total + row.costUsd, 0);
  const byModel = rawModels
    .map((row) => ({ ...row, costUsd: modelCost > 0 ? (row.costUsd / modelCost) * costUsd : 0 }))
    .sort((a, b) => b.costUsd - a.costUsd);
  const byProvider = providerRows(byModel, range);
  const series = withProviderCost(rawSeries, byProvider, rng(`providers-${range}`));

  const totals = { tokens, costUsd, requests };
  const byAgent = shareRows(
    agents
      .filter((agent) => AGENT_WEIGHTS[agent.id])
      .map((agent) => ({
        id: agent.id,
        label: agent.name,
        sublabel: agent.role,
        weights: AGENT_WEIGHTS[agent.id]!,
      })),
    totals,
    random,
  ).sort((a, b) => b.costUsd - a.costUsd);

  const byProject = shareRows(
    PROJECTS.map(([id, label, w]) => ({
      id,
      label,
      weights: [w, w, w] as [number, number, number],
    })),
    totals,
    random,
  );

  return {
    range,
    totals: {
      tokens,
      costUsd,
      requests,
      activeAgents: byAgent.filter((row) => row.requests > 0).length,
      cacheHitRate: cached / Math.max(1, cached + input),
      trend: {
        tokens: trendOf(tokens, sum(previous, totalTokens)),
        costUsd: trendOf(
          costUsd,
          sum(previous, (p) => p.costUsd),
        ),
        requests: trendOf(
          requests,
          sum(previous, (p) => p.requests),
        ),
      },
    },
    series,
    byProvider,
    byModel,
    byAgent,
    byProject,
    activityHeatmap: heatmap(range),
    sessions: sessions(range),
    budget: budget(blend),
  };
}
