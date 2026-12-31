import { partOf } from './budgets.ts';
import { met, type Run } from './result.ts';
import type { Alarm } from './trend.ts';

/** The table for the summary of the job and for the checklist of a release (M18). */
export function table(run: Run): string {
  const rows = run.rows.map((row) => {
    const part = partOf(row.id);
    const limit = `${part?.atLeast ? '≥' : '≤'} ${String(part?.limit)} ${row.unit}`;
    const verdict = met(row) ? 'met' : '**missed**';
    return `| ${row.id} | ${part?.what ?? ''} | ${String(row.value)} | ${limit} | ${row.kind} | ${String(row.n)} | ${verdict} |`;
  });
  return [
    `### Speed on ${run.runner}, ${run.commit.slice(0, 12)}`,
    '',
    `Load before the run: ${run.load === null ? 'unknown' : String(run.load)}.`,
    '',
    '| Id | Metric | Value | Budget | Kind | Runs | Result |',
    '| --- | --- | ---: | --- | --- | ---: | --- |',
    ...rows,
    '',
    ...run.others.map(
      ({ name, value, unit, budget }) =>
        `- ${name}: ${value.toFixed(1)} ${unit}${budget === null ? '' : ` (budget ${String(budget)})`}`,
    ),
    '',
  ].join('\n');
}

/** A warning on the page of the job. It fails nothing. */
export const annotation = ({ id, before, now, by }: Alarm): string =>
  `::warning title=perf-trend ${id}::${id} is ${String(Math.round(by * 100))} % worse: median ${String(now)} after ${String(before)}`;
