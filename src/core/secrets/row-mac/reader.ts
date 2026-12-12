import type { Buffer } from 'node:buffer';
import type { VaultState } from '@koda/contracts/entities/vault';
import type { Db } from '../../db';
import type { CoveredRows } from '../covered-rows';
import { canonicalRow, keyOf, macColumnOf, narrowerOf } from '../covered-rows';
import type { Integrity } from './integrity';
import { applyOverlay, readOverlay } from './overlay';
import { stateMacValid, readState } from './state';
import type { Trusted } from './trusted';
import type { CoveredEntry, Row } from './types';

/**
 * How the decision cache reads covered rows (L03 §5.14, L09 §5.19 "Locked vault"): every value is
 * the narrower of stored and overlay; a revoked row is absent at once. Until the vault is
 * unlocked and the first load has verified the rows, every `default` row is also narrowed to its
 * default and no grant row applies except an `ask` rule (it can only narrow, guardrails #14).
 * After the load every row is verified again at each read (adv-m3 tools #2): its MAC and its
 * version against what this process verified or signed; a row that fails is read as its reset
 * (narrower of found and default; a grant absent) and the load runs again to reset and report it.
 * Offered to `core/guardrails` (G), which keeps its own never-lowering cache on top.
 */
export interface CoveredReader {
  /** The row as decisions see it, or `null` when it grants nothing now. */
  effective(table: string, row: Row): Row | null;
  /**
   * An absent row of a table whose absent row means its default (`settings`, a target with no
   * `unsandboxed_targets` row): `row` holds the default; only the overlay can narrow it.
   */
  absent(table: string, row: Row): Row | null;
  /** True while every effective mode is capped at `ask` (L09 §5.1, §5.19). */
  capAtAsk(): boolean;
  /** True once grant rows may apply (unlocked and verified). */
  grantsApply(): boolean;
}

export function createCoveredReader(deps: {
  db: Db;
  registry: CoveredRows;
  integrity: Integrity;
  trusted: Trusted;
  keyFor(keyId: string): Buffer | undefined;
  vaultState(): VaultState;
  /** A row failed verification after the load: run the load again (debounced by the caller). */
  onUnverified(): void;
  /** A failed verification is waiting for the load that resets and reports it: cap at `ask`. */
  suspect(): boolean;
}): CoveredReader {
  const loaded = () => deps.vaultState() === 'unlocked' && deps.integrity.status() !== 'pending';

  function storedMac(entry: CoveredEntry, key: string): string | undefined {
    const keyColumn = entry.key[0] ?? 'id';
    const mac: unknown = deps.db.conn
      .prepare(
        `select ${macColumnOf(entry)} from ${entry.table} where ${keyColumn} = ?${
          entry.where ? ` and (${entry.where})` : ''
        }`,
      )
      .pluck()
      .get(key);
    return typeof mac === 'string' ? mac : undefined;
  }

  /** `guardrail_state`: the narrower of the stored row and what this process verified last. */
  function stateRow(entry: CoveredEntry, narrowed: Row): Row {
    const snap = deps.trusted.get();
    if (snap?.mode === 'versions') {
      const out: Row = { ...narrowed };
      for (const column of entry.columns) {
        const known = (snap.state as unknown as Row)[column] ?? null;
        out[column] = narrowerOf(entry, '1', column, narrowed[column] ?? null, known);
      }
      return out;
    }
    return stateMacValid(readState(deps.db.conn), deps.keyFor)
      ? narrowed
      : (entry.sanitize(narrowed).row ?? narrowed);
  }

  /**
   * A row that fails verification reads as its reset; a `default` row also keeps the narrower of
   * that and the values last verified for its key, so a signed narrowing is never lost.
   */
  function unverified(entry: CoveredEntry, key: string, found: Row): Row | null {
    const reset = entry.sanitize(found).row;
    const known = deps.trusted.known(entry.table, key);
    if (reset === null || entry.kind !== 'default' || known === undefined) return reset;
    const out: Row = { ...reset };
    for (const column of entry.columns) {
      out[column] = narrowerOf(entry, key, column, reset[column] ?? null, known[column] ?? null);
    }
    return out;
  }

  return {
    effective(table, row) {
      const entry = deps.registry.get(table);
      if (!entry) return row;
      const key = keyOf(entry, row);
      const narrowed = applyOverlay(deps.registry, readOverlay(deps.db.conn), table, key, row);
      if (narrowed === null) return null;
      if (!loaded()) return entry.sanitize(narrowed).row;
      if (entry.role === 'state') return stateRow(entry, narrowed);
      const mac = storedMac(entry, key);
      // The caller's covered values must be exactly the ones signed at the recorded version.
      const canonical = canonicalRow(entry, row);
      if (mac !== undefined && deps.trusted.verify(table, key, canonical, mac, deps.keyFor)) {
        return narrowed;
      }
      deps.onUnverified();
      return unverified(entry, key, narrowed);
    },
    absent(table, row) {
      const entry = deps.registry.get(table);
      if (!entry) return row;
      return applyOverlay(deps.registry, readOverlay(deps.db.conn), table, keyOf(entry, row), row);
    },
    capAtAsk: () => deps.integrity.capped() || deps.suspect(),
    grantsApply: loaded,
  };
}
