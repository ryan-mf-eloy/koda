import type { SessionUsageRow, UsageReport } from '@/domain';
import { applyFilters, filterSessions, isEmptyReport, sparkValues } from './report-utils';
import { buildSessionSteps } from './session-steps';

const point = (tokens: number) => ({
  date: '2026-12-01T00:00:00.000Z',
  inputTokens: tokens / 2,
  outputTokens: tokens / 4,
  cachedTokens: tokens / 4,
  costUsd: tokens / 1000,
  requests: tokens / 100,
  costByProvider: { anthropic: (tokens / 1000) * 0.75, openai: (tokens / 1000) * 0.25 },
});

const row = (id: string, share: number) => ({
  id,
  label: id,
  tokens: 1000 * share,
  costUsd: share,
  requests: 10 * share,
  share,
  trend: 0,
});

const report: UsageReport = {
  range: '7d',
  totals: {
    tokens: 1000,
    costUsd: 1,
    requests: 10,
    activeAgents: 2,
    cacheHitRate: 0.3,
    trend: { tokens: 0, costUsd: 0, requests: 0 },
  },
  series: [point(400), point(600)],
  byProvider: [
    {
      id: 'anthropic',
      brand: 'anthropic',
      label: 'Anthropic',
      apiCostUsd: 0.25,
      costUsd: 0.75,
      tokens: 750,
      share: 0.75,
      plan: { name: 'Max', monthlyUsd: 200, costUsd: 46, used: 0.5 },
    },
    {
      id: 'openai',
      brand: 'openai',
      label: 'OpenAI',
      apiCostUsd: 0.25,
      costUsd: 0.25,
      tokens: 250,
      share: 0.25,
    },
  ],
  byModel: [row('opus', 0.75), row('haiku', 0.25)],
  byAgent: [row('rune', 0.6), row('nova', 0.4)],
  byProject: [row('acme-web', 1)],
  activityHeatmap: [[0.5]],
  sessions: [
    {
      id: 's1',
      title: 'Fix Safari tap',
      agentId: 'rune',
      modelId: 'opus',
      startedAt: '',
      durationSeconds: 60,
      tokens: 10,
      costUsd: 0.1,
      status: 'completed',
    },
    {
      id: 's2',
      title: 'Plan launch',
      agentId: 'nova',
      modelId: 'haiku',
      startedAt: '',
      durationSeconds: 60,
      tokens: 10,
      costUsd: 0.1,
      status: 'failed',
    },
  ],
  budget: { monthlyLimitUsd: 100, spentUsd: 40, projectedUsd: 110 },
};

describe('applyFilters', () => {
  it('returns the report untouched without filters', () => {
    expect(applyFilters(report, {})).toBe(report);
  });

  it('scales totals and series by the selected row', () => {
    const filtered = applyFilters(report, { agentId: 'rune' });
    expect(filtered.totals.tokens).toBe(600);
    expect(filtered.series[0]!.inputTokens).toBe(120);
    expect(filtered.series[0]!.costByProvider.anthropic).toBeCloseTo(0.4 * 0.75 * 0.6, 6);
    expect(filtered.byProvider.map((r) => r.tokens)).toEqual([450, 150]);
    expect(filtered.byProvider[0]!.plan?.costUsd).toBe(46);
    expect(filtered.byAgent).toHaveLength(1);
    expect(filtered.byAgent[0]!.share).toBe(1);
    expect(filtered.byModel.map((r) => r.tokens)).toEqual([450, 150]);
    expect(filtered.sessions.map((s) => s.id)).toEqual(['s1']);
  });

  it('is empty for a model with no usage', () => {
    const filtered = applyFilters(report, { modelId: 'gemini' });
    expect(isEmptyReport(filtered)).toBe(true);
    expect(filtered.sessions).toHaveLength(0);
  });
});

describe('filterSessions', () => {
  it('matches title case-insensitively and by status', () => {
    expect(filterSessions(report.sessions, 'safari', 'all').map((s) => s.id)).toEqual(['s1']);
    expect(filterSessions(report.sessions, '', 'failed').map((s) => s.id)).toEqual(['s2']);
    expect(filterSessions(report.sessions, 'safari', 'failed')).toHaveLength(0);
  });
});

describe('sparkValues', () => {
  it('buckets long series and keeps the sum', () => {
    const series = Array.from({ length: 90 }, () => point(100));
    const values = sparkValues(series, (p) => p.requests, 15);
    expect(values).toHaveLength(15);
    expect(values.reduce((a, b) => a + b, 0)).toBeCloseTo(90, 6);
  });
});

describe('buildSessionSteps', () => {
  const session: SessionUsageRow = {
    id: 'session-x',
    title: 'Refactor pricing table',
    agentId: 'rune',
    modelId: 'opus',
    startedAt: '',
    durationSeconds: 1800,
    tokens: 812_345,
    costUsd: 4.2,
    status: 'failed',
  };

  it('adds up to the session and is deterministic', () => {
    const steps = buildSessionSteps(session);
    expect(steps).toEqual(buildSessionSteps(session));
    const tokens = steps.reduce((s, x) => s + x.inputTokens + x.outputTokens + x.cachedTokens, 0);
    expect(tokens).toBe(session.tokens);
    expect(steps.reduce((s, x) => s + x.durationSeconds, 0)).toBe(session.durationSeconds);
    expect(steps.reduce((s, x) => s + x.costUsd, 0)).toBeCloseTo(session.costUsd, 6);
    expect(steps.at(-1)!.failed).toBe(true);
  });
});
