import type { Principal } from '@koda/contracts/principal';
import type { WriteTx } from '../../db';
import { KodaError, isKodaError } from '../../kernel';
import {
  canonicalRow,
  keyOf,
  type CoveredChange,
  type CoveredEntry,
  type CoveredRows,
  type VaultInfo,
} from '../../secrets';

/**
 * The one adapter every covered-row owner signs through (L03 §5.14, M3 integration): the
 * canonical bytes of a row always come from its `COVERED_ROWS` entry (M's registry), never from a
 * second column list kept by the owner, so a row written by G, A, P, T, L10 or L26 verifies at the
 * next load exactly as it was signed.
 */
export interface CoveredSigning {
  readonly registry: CoveredRows;
  unlocked(): boolean;
  /**
   * The vault exists and is locked (passphrase). Without any vault (`uninitialized`, `unavailable`,
   * `unreadable`) nothing can be signed or verified: owners write as before M3 and M's load treats
   * the rows when a vault exists (L03 §5.14 "reset case").
   */
  locked(): boolean;
  /** Step 1 of the protocol: the ticket `signStored` / `macOf` / `apply` take. */
  prepare(changes: readonly CoveredChange[]): Promise<unknown>;
  /** Commits a ticket that signs no row (deletes only) in the owner's transaction. */
  apply(tx: WriteTx, ticket: unknown): void;
  /** `prepareCovered`, then `fn` in one `db.write`; a stale ticket (`db.conflict`) retries once. */
  write<T>(changes: readonly CoveredChange[], fn: (tx: WriteTx, ticket: unknown) => T): Promise<T>;
  /** Signs the row stored under `key` (written earlier in `tx`) and stores its MAC. */
  signStored(tx: WriteTx, table: string, key: string, ticket: unknown): string;
  /** The MAC of a row given by its values (the row is written by the caller with it). */
  macOf(
    table: string,
    key: string,
    values: Readonly<Record<string, unknown>>,
    tx: WriteTx,
    ticket: unknown,
  ): string;
  /** True when the stored row under `key` carries a valid MAC. */
  verifyStored(table: string, key: string): boolean;
  /** A narrowing while locked: one overlay row per covered column of `values` (§5.14 item 1). */
  narrowLocked(
    tx: WriteTx,
    table: string,
    key: string,
    values: Readonly<Record<string, unknown>>,
    by: Principal,
  ): void;
}

type Row = Record<string, string | number | null>;

const asValue = (value: unknown): string | number | null =>
  typeof value === 'string' || typeof value === 'number' ? value : value === null ? null : null;

export function entryOf(registry: CoveredRows, table: string): CoveredEntry {
  const entry = registry.get(table);
  if (!entry) throw new KodaError('core.internal', { detail: `not a covered table: ${table}` });
  return entry;
}

export function createCoveredSigning(deps: {
  db: { conn: WriteTx['conn']; write<T>(fn: (tx: WriteTx) => T): T };
  registry: CoveredRows;
  vault: VaultInfo;
}): CoveredSigning {
  const { registry, vault } = deps;
  const macColumn = (entry: CoveredEntry) => entry.macColumn ?? 'mac';
  const keyColumn = (entry: CoveredEntry) => entry.key[0] ?? 'id';
  const readRow = (conn: WriteTx['conn'], entry: CoveredEntry, key: string): Row | undefined =>
    conn.prepare(`select * from ${entry.table} where ${keyColumn(entry)} = ?`).get(key) as
      Row | undefined;
  const rowOf = (entry: CoveredEntry, key: string, values: Readonly<Record<string, unknown>>) => {
    const row: Row = { [keyColumn(entry)]: key };
    for (const [column, value] of Object.entries(values)) row[column] = asValue(value);
    return row;
  };

  return {
    registry,
    unlocked: () => vault.state() === 'unlocked',
    locked: () => vault.state() === 'locked',
    prepare: (changes) => vault.prepareCovered(changes),
    apply: (tx, ticket) => vault.applyCovered(tx, ticket),
    async write(changes, fn) {
      for (let attempt = 0; ; attempt++) {
        const ticket = await vault.prepareCovered(changes);
        try {
          return deps.db.write((tx) => fn(tx, ticket));
        } catch (error) {
          if (attempt === 0 && isKodaError(error) && error.code === 'db.conflict') continue;
          throw error;
        }
      }
    },
    signStored(tx, table, key, ticket) {
      const entry = entryOf(registry, table);
      const row = readRow(tx.conn, entry, key);
      if (!row) throw new KodaError('core.internal', { detail: `covered row missing: ${table}` });
      const mac = vault.rowMac(table, keyOf(entry, row), canonicalRow(entry, row), tx, ticket);
      tx.conn
        .prepare(`update ${table} set ${macColumn(entry)} = ? where ${keyColumn(entry)} = ?`)
        .run(mac, key);
      return mac;
    },
    macOf(table, key, values, tx, ticket) {
      const entry = entryOf(registry, table);
      return vault.rowMac(table, key, canonicalRow(entry, rowOf(entry, key, values)), tx, ticket);
    },
    verifyStored(table, key) {
      const entry = entryOf(registry, table);
      const row = readRow(deps.db.conn, entry, key);
      if (!row) return false;
      const mac = row[macColumn(entry)];
      if (typeof mac !== 'string' || mac === 'unsigned') return false;
      try {
        return vault.verifyRowMac(table, key, canonicalRow(entry, row), mac);
      } catch {
        return false;
      }
    },
    narrowLocked(tx, table, key, values, by) {
      const entry = entryOf(registry, table);
      for (const [column, value] of Object.entries(values)) {
        if (!entry.columns.includes(column)) continue;
        vault.narrowCovered(tx, table, key, column, asValue(value), by);
      }
    },
  };
}
