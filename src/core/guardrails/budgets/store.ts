import * as z from 'zod';
import {
  BudgetBasisSchema,
  BudgetScopeSchema,
  type BudgetBasis,
  type BudgetScope,
} from '@koda/contracts/entities/guardrails';
import type { Db } from '../../db';
import type { Narrowings } from '../kill-switch/covered';

/**
 * `budgets` rows (L09 §2.3) as A reads them: every covered value is the narrower of the stored
 * row and its overlay rows in `guardrail_narrowings` (L03 §5.14 item 1), so a narrowing made
 * while the vault was locked applies at once.
 */

export const BUDGETS_TABLE = 'budgets';
/** The seeded ids of L09 §5.13 (migration `20261221000400_guardrails_init`). */
export const SEEDED_BUDGET_IDS: ReadonlySet<string> = new Set([
  'bud_00000000000000000000000001',
  'bud_00000000000000000000000002',
]);

export interface BudgetRow {
  id: string;
  scope: BudgetScope;
  agentId: string | null;
  limitMicroUsd: number;
  limitTokens: number | null;
  basis: BudgetBasis;
  warnRatio: number;
  enabled: boolean;
}

const RawRow = z.object({
  id: z.string(),
  scope: BudgetScopeSchema,
  agent_id: z.string().nullable(),
  limit_micro_usd: z.number().int(),
  limit_tokens: z.number().int().nullable(),
  basis: BudgetBasisSchema,
  warn_ratio: z.number(),
  enabled: z.number().int(),
});

const COLUMNS = 'id, scope, agent_id, limit_micro_usd, limit_tokens, basis, warn_ratio, enabled';

/** The covered columns in their canonical order (the `COVERED_ROWS` entry M registers). */
export function coveredValues(row: BudgetRow): Record<string, unknown> {
  return {
    scope: row.scope,
    agent_id: row.agentId,
    limit_micro_usd: row.limitMicroUsd,
    limit_tokens: row.limitTokens,
    basis: row.basis,
    warn_ratio: row.warnRatio,
    enabled: row.enabled ? 1 : 0,
  };
}

const lowerOrSet = (a: number | null, b: number | null) =>
  a === null ? b : b === null ? a : Math.min(a, b);

/** `narrower(column, a, b)` for `budgets` (L03 §5.14): the value that allows less. */
export function narrowBudget(row: BudgetRow, col: string, value: unknown): BudgetRow {
  switch (col) {
    case 'limit_micro_usd':
      return typeof value === 'number'
        ? { ...row, limitMicroUsd: Math.min(row.limitMicroUsd, value) }
        : row;
    case 'limit_tokens':
      return typeof value === 'number' || value === null
        ? { ...row, limitTokens: lowerOrSet(row.limitTokens, value) }
        : row;
    case 'enabled':
      return value === 1 || value === true ? { ...row, enabled: true } : row;
    case 'basis':
      return value === 'equivalent' ? { ...row, basis: 'equivalent' } : row;
    case 'warn_ratio':
      return typeof value === 'number'
        ? { ...row, warnRatio: Math.min(row.warnRatio, value) }
        : row;
    default:
      return row;
  }
}

export interface BudgetStore {
  get(id: string): BudgetRow | undefined;
  all(): BudgetRow[];
  /** The row of `(scope, agentId)` itself (not the default it falls back to). */
  own(scope: BudgetScope, agentId: string | null): BudgetRow | undefined;
  /** The row that applies to `agentId` for `scope`: its own, else the default (agent NULL). */
  effective(scope: BudgetScope, agentId: string): BudgetRow | undefined;
}

export function createBudgetStore(
  db: Db,
  narrowings: Narrowings,
  verified?: (id: string) => Record<string, unknown> | null | undefined,
): BudgetStore {
  const c = db.conn;
  const getStmt = c.prepare(`select ${COLUMNS} from budgets where id = ?`);
  const allStmt = c.prepare(`select ${COLUMNS} from budgets order by scope, agent_id, id`);
  const ownStmt = c.prepare(
    `select ${COLUMNS} from budgets where scope = ? and ifnull(agent_id, '') = ?`,
  );
  const read = (raw: unknown): BudgetRow | undefined => {
    if (raw === undefined) return undefined;
    const found = RawRow.parse(raw);
    // A row changed in the database after the load is read as M's reset of it (adv-m3 tools #2).
    const checked = verified?.(found.id);
    const parsed = checked ? RawRow.safeParse({ ...found, ...checked }) : undefined;
    const r = parsed?.success ? parsed.data : found;
    let row: BudgetRow = {
      id: r.id,
      scope: r.scope,
      agentId: r.agent_id,
      limitMicroUsd: r.limit_micro_usd,
      limitTokens: r.limit_tokens,
      basis: r.basis,
      warnRatio: r.warn_ratio,
      enabled: r.enabled === 1,
    };
    for (const n of narrowings.of(BUDGETS_TABLE, row.id)) row = narrowBudget(row, n.col, n.value);
    return row;
  };
  const own = (scope: BudgetScope, agentId: string | null) =>
    read(ownStmt.get(scope, agentId ?? ''));
  return {
    get: (id) => read(getStmt.get(id)),
    all: () =>
      allStmt
        .all()
        .map((raw) => read(raw))
        .filter((r): r is BudgetRow => r !== undefined),
    own,
    effective: (scope, agentId) => own(scope, agentId) ?? own(scope, null),
  };
}
