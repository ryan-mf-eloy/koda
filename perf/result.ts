import * as z from 'zod';
import { BUDGETS, partOf, type Job } from './budgets.ts';

/** One JSON file for each run (L27 §5.4). Every reader parses it. */

export const RowSchema = z.strictObject({
  id: z.string(),
  kind: z.enum(['counter', 'timing', 'memory']),
  value: z.number().nonnegative(),
  unit: z.string(),
  /** How many measurements the value stands for. */
  n: z.int().positive(),
  /** More about the value: the first run, the median, the longest. */
  facts: z.record(z.string(), z.union([z.number(), z.string()])).optional(),
});
export type Row = z.infer<typeof RowSchema>;

export const RunSchema = z.strictObject({
  runner: z.string().min(1),
  commit: z.string(),
  at: z.iso.datetime(),
  /** The load of the machine before the run, where the system tells one. */
  load: z.number().nullable(),
  rows: z.array(RowSchema),
  /** Counters without a fixed number (L27 §5.2): their budget is the baseline. */
  counters: z.record(z.string(), z.int().nonnegative()),
});
export type Run = z.infer<typeof RunSchema>;

export const BaselineSchema = z.strictObject({
  runner: z.string(),
  counters: z.record(z.string(), z.int().nonnegative()),
});
export type Baseline = z.infer<typeof BaselineSchema>;

/** A row of a known id. A value without a budget has no place in the result. */
export function row(id: string, value: number, n: number, facts?: Row['facts']): Row {
  const part = partOf(id);
  if (!part) throw new Error(`no budget ${id}`);
  return {
    ...{ id, kind: part.kind, unit: part.unit, n },
    value: Math.round(value * 1_000) / 1_000,
    ...(facts ? { facts } : {}),
  };
}

/** The ids that these jobs owe and the run does not have. */
export function missing(rows: readonly Pick<Row, 'id'>[], jobs: readonly Job[]): string[] {
  const has = new Set(rows.map((one) => one.id));
  return BUDGETS.filter((part) => jobs.includes(part.job) && !has.has(part.id)).map((p) => p.id);
}

export function met({ id, value }: Pick<Row, 'id' | 'value'>): boolean {
  const part = partOf(id);
  if (!part) return false;
  return part.atLeast ? value >= part.limit : value <= part.limit;
}
