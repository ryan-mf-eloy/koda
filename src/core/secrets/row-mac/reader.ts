import type { VaultState } from '@koda/contracts/entities/vault';
import type { Db } from '../../db';
import type { CoveredRows } from '../covered-rows';
import { keyOf } from '../covered-rows';
import type { Integrity } from './integrity';
import { applyOverlay, readOverlay } from './overlay';
import type { Row } from './types';

/**
 * How the decision cache reads covered rows (L03 §5.14, L09 §5.19 "Locked vault"): every value is
 * the narrower of stored and overlay; a revoked row is absent at once. Until the vault is
 * unlocked and the first load has verified the rows, every `default` row is also narrowed to its
 * default and no grant row applies except an `ask` rule (it can only narrow, guardrails #14).
 * Offered to `core/guardrails` (G), which keeps its own never-lowering cache on top.
 */
export interface CoveredReader {
  /** The row as decisions see it, or `null` when it grants nothing now. */
  effective(table: string, row: Row): Row | null;
  /** True while every effective mode is capped at `ask` (L09 §5.1, §5.19). */
  capAtAsk(): boolean;
  /** True once grant rows may apply (unlocked and verified). */
  grantsApply(): boolean;
}

export function createCoveredReader(deps: {
  db: Db;
  registry: CoveredRows;
  integrity: Integrity;
  vaultState(): VaultState;
}): CoveredReader {
  const trusted = () => deps.vaultState() === 'unlocked' && deps.integrity.status() !== 'pending';
  return {
    effective(table, row) {
      const entry = deps.registry.get(table);
      if (!entry) return row;
      const key = keyOf(entry, row);
      const narrowed = applyOverlay(deps.registry, readOverlay(deps.db.conn), table, key, row);
      if (narrowed === null || trusted()) return narrowed;
      return entry.sanitize(narrowed).row;
    },
    capAtAsk: () => deps.integrity.capped(),
    grantsApply: trusted,
  };
}
