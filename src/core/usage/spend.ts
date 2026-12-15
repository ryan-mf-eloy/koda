import { KodaError } from '../kernel';
import type { Db } from '../db';

/**
 * L21 §5.4 `spend(q)`: how much has been spent, as the split plus tokens, for L09's budgets (the
 * `Spend` port of `guardrails/budgets`). Money is exact: `usage_hourly` is maintained in the same
 * transaction as each ledger insert, and a run's tree is read from the raw rows.
 *
 * No in-flight estimate is added here: a call that has not reported has no row, and L09 prices the
 * next call itself (`maxNextCallCost`, §5.13). A call cut short is a ledger row marked `estimated`
 * (§5.8) and is counted as soon as it is written. `tokens` is the input + output tokens of rows
 * with no price (cost NULL, or 0 on a non-local source), the ones L09 bounds by tokens. `usage_hourly`
 * keeps no per-row cost, so for the two hourly scopes a group with any unpriced row counts all of
 * its tokens: an upper bound, which can only make a token limit trip earlier, never later.
 */

export type SpendQuery =
  | { scope: 'run'; rootRunId: string }
  | { scope: 'agent-day'; agentId: string; day: string }
  | { scope: 'workspace-month'; month: string };

export interface SpendTotals {
  billedMicro: number;
  equivalentMicro: number;
  unpricedRequests: number;
  tokens: number;
  estimatedRequests: number;
}

export interface Spend {
  spend(query: SpendQuery): SpendTotals;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;

interface Row {
  billed: number;
  equivalent: number;
  unpriced: number;
  tokens: number;
  estimated: number;
}

function totals(row: Row | undefined): SpendTotals {
  return {
    billedMicro: row?.billed ?? 0,
    equivalentMicro: row?.equivalent ?? 0,
    unpricedRequests: row?.unpriced ?? 0,
    tokens: row?.tokens ?? 0,
    estimatedRequests: row?.estimated ?? 0,
  };
}

function invalid(detail: string): never {
  throw new KodaError('core.internal', { detail });
}

export function createSpend(deps: { db: Pick<Db, 'conn'> }): Spend {
  const { conn } = deps.db;
  const run = conn.prepare(
    `select coalesce(sum(billed_micro), 0) as billed,
            coalesce(sum(equivalent_micro), 0) as equivalent,
            coalesce(sum(cost_micro is null), 0) as unpriced,
            coalesce(sum(case when cost_micro is null or (cost_micro = 0 and source != 'local')
                              then input_tokens + output_tokens else 0 end), 0) as tokens,
            coalesce(sum(estimated), 0) as estimated
       from usage_events where root_run_id = ?`,
  );
  const hourly = (cut: string) => `
    select coalesce(sum(billed_micro), 0) as billed,
           coalesce(sum(equivalent_micro), 0) as equivalent,
           coalesce(sum(unpriced), 0) as unpriced,
           coalesce(sum(case when unpriced > 0
                              or (source != 'local' and billed_micro = 0 and equivalent_micro = 0)
                             then input_tokens + output_tokens else 0 end), 0) as tokens,
           coalesce(sum(estimated), 0) as estimated
      from usage_hourly where ${cut}`;
  const agentDay = conn.prepare(hourly('agent_id = ? and substr(local_bucket, 1, 10) = ?'));
  const month = conn.prepare(hourly('substr(local_bucket, 1, 7) = ?'));
  return {
    spend(query) {
      switch (query.scope) {
        case 'run':
          return totals(run.get(query.rootRunId) as Row | undefined);
        case 'agent-day':
          if (!DAY.test(query.day)) invalid('spend: invalid day');
          return totals(agentDay.get(query.agentId, query.day) as Row | undefined);
        case 'workspace-month':
          if (!MONTH.test(query.month)) invalid('spend: invalid month');
          return totals(month.get(query.month) as Row | undefined);
      }
    },
  };
}
