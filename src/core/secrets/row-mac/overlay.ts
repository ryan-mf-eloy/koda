import type Database from 'better-sqlite3';
import type { Principal } from '@koda/contracts/principal';
import { KodaError } from '../../kernel';
import type { CoveredRows } from '../covered-rows';
import { narrowerOf } from '../covered-rows';
import type { CoveredValue, Row } from './types';

/**
 * The uncovered overlay `guardrail_narrowings` (L03 §5.14 item 1): narrowings and revocations
 * written while a signed write is not possible. A row can only narrow: every covered value is
 * read as `narrower(stored, overlay)`, and a `col = '*'` row (`"revoked"`) makes the covered row
 * absent at once. Merged into the covered rows at the first load while unlocked.
 */

export const REVOKED_COLUMN = '*';

export interface OverlayRow {
  id: number;
  tbl: string;
  row_key: string;
  col: string;
  /** Parsed JSON value (`"revoked"` for `*`). */
  value: CoveredValue;
}

export function readOverlay(conn: Database.Database): OverlayRow[] {
  const rows = conn
    .prepare('select id, tbl, row_key, col, value from guardrail_narrowings order by id')
    .all() as { id: number; tbl: string; row_key: string; col: string; value: string }[];
  return rows.map((r) => ({ ...r, value: parseValue(r.value) }));
}

function parseValue(raw: string): CoveredValue {
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === 'string' || typeof value === 'number' || value === null ? value : raw;
  } catch {
    return null;
  }
}

export function createOverlay(deps: { registry: CoveredRows; now(): number }) {
  function requireCovered(table: string, column: string) {
    const entry = deps.registry.get(table);
    if (!entry || (entry.role === 'state' && column === REVOKED_COLUMN)) {
      throw new KodaError('core.internal', { detail: `not a covered table: ${table}` });
    }
    if (column !== REVOKED_COLUMN && !entry.columns.includes(column)) {
      throw new KodaError('core.internal', { detail: `not a covered column: ${table}.${column}` });
    }
  }

  return {
    /** Writes a narrowing in the caller's transaction (any vault state, never fails on it). */
    narrow(
      conn: Database.Database,
      table: string,
      key: string,
      column: string,
      value: CoveredValue,
      by: Principal,
    ): void {
      requireCovered(table, column);
      conn
        .prepare(
          'insert into guardrail_narrowings (tbl, row_key, col, value, at, by) values (?, ?, ?, ?, ?, ?)',
        )
        .run(table, key, column, JSON.stringify(value), deps.now(), by);
    },
    /** A revocation or system delete (`col = '*'`, `"revoked"`). */
    revoke(conn: Database.Database, table: string, key: string, by: Principal): void {
      requireCovered(table, REVOKED_COLUMN);
      conn
        .prepare(
          `insert into guardrail_narrowings (tbl, row_key, col, value, at, by)
           values (?, ?, '*', '"revoked"', ?, ?)`,
        )
        .run(table, key, deps.now(), by);
    },
  };
}

/** True when an overlay row revokes `(table, key)`. */
export function isRevoked(overlay: readonly OverlayRow[], table: string, key: string): boolean {
  return overlay.some((o) => o.tbl === table && o.row_key === key && o.col === REVOKED_COLUMN);
}

/** `row` narrowed by every overlay row naming it, or `null` when one revokes it. */
export function applyOverlay(
  registry: CoveredRows,
  overlay: readonly OverlayRow[],
  table: string,
  key: string,
  row: Row,
): Row | null {
  const entry = registry.get(table);
  if (!entry) return row;
  let result: Row = { ...row };
  for (const o of overlay) {
    if (o.tbl !== table || o.row_key !== key) continue;
    if (o.col === REVOKED_COLUMN) return null;
    if (!entry.columns.includes(o.col)) continue;
    if (entry.acceptsOverlay && !entry.acceptsOverlay(result, o.col, o.value)) continue;
    result = { ...result, [o.col]: narrowerOf(entry, key, o.col, result[o.col] ?? null, o.value) };
  }
  return result;
}
