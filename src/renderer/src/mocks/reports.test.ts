import { buildUsageReport, rangePoints } from './reports';

const ranges = ['24h', '7d', '30d', '90d'] as const;

describe('buildUsageReport', () => {
  it.each(ranges)('is deterministic for %s', (range) => {
    expect(buildUsageReport(range)).toEqual(buildUsageReport(range));
  });

  it.each([
    ['24h', 24],
    ['7d', 7],
    ['30d', 30],
    ['90d', 90],
  ] as const)('%s has %i points', (range, count) => {
    expect(buildUsageReport(range).series).toHaveLength(count);
    expect(rangePoints[range]).toBe(count);
  });

  it.each(ranges)('keeps totals consistent with the series and breakdowns (%s)', (range) => {
    const report = buildUsageReport(range);
    const tokens = report.series.reduce(
      (sum, p) => sum + p.inputTokens + p.outputTokens + p.cachedTokens,
      0,
    );
    const cost = report.series.reduce((sum, p) => sum + p.costUsd, 0);
    expect(report.totals.tokens).toBe(tokens);
    expect(report.totals.costUsd).toBeCloseTo(cost, 6);

    for (const rows of [report.byModel, report.byAgent, report.byProject]) {
      const share = rows.reduce((sum, row) => sum + row.share, 0);
      expect(share).toBeCloseTo(1, 2);
      const rowCost = rows.reduce((sum, row) => sum + row.costUsd, 0);
      expect(rowCost).toBeCloseTo(cost, 4);
    }
  });

  it.each(ranges)('splits daily cost by provider and plan vs API (%s)', (range) => {
    const report = buildUsageReport(range);
    for (const p of report.series) {
      const split = Object.values(p.costByProvider).reduce((a, b) => a + b, 0);
      expect(split).toBeCloseTo(p.costUsd, 6);
    }
    const share = report.byProvider.reduce((sum, row) => sum + row.share, 0);
    expect(share).toBeCloseTo(1, 6);
    const anthropic = report.byProvider.find((row) => row.id === 'anthropic');
    expect(anthropic?.plan?.name).toBeTruthy();
    expect(anthropic!.apiCostUsd).toBeLessThan(anthropic!.costUsd);
    const local = report.byProvider.find((row) => row.local);
    expect(local?.apiCostUsd).toBe(0);
  });

  it('has seven agents, a 7×24 heatmap in 0..1 and about 25 sessions', () => {
    const report = buildUsageReport('30d');
    expect(report.byAgent).toHaveLength(7);
    expect(report.activityHeatmap).toHaveLength(7);
    expect(report.activityHeatmap.every((row) => row.length === 24)).toBe(true);
    expect(Math.max(...report.activityHeatmap.flat())).toBe(1);
    expect(Math.min(...report.activityHeatmap.flat())).toBeGreaterThanOrEqual(0);
    expect(report.sessions.length).toBeGreaterThanOrEqual(20);
  });

  it('keeps a session identical across ranges, showing fewer in shorter ones', () => {
    const day = buildUsageReport('24h').sessions;
    const month = buildUsageReport('30d').sessions;
    expect(day.length).toBeLessThan(month.length);
    expect(month.slice(0, day.length)).toEqual(day);
  });

  it('projects the month slightly over budget', () => {
    const { budget } = buildUsageReport('30d');
    expect(budget.projectedUsd).toBeGreaterThan(budget.monthlyLimitUsd);
    expect(budget.projectedUsd).toBeLessThan(budget.monthlyLimitUsd * 1.25);
    expect(budget.spentUsd).toBeLessThan(budget.projectedUsd);
  });

  it('grows: longer ranges cost more and trends are positive overall', () => {
    const week = buildUsageReport('7d');
    const month = buildUsageReport('30d');
    expect(month.totals.costUsd).toBeGreaterThan(week.totals.costUsd * 3);
    expect(month.totals.trend.tokens).toBeGreaterThan(0);
  });
});
