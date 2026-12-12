import type { Buffer } from 'node:buffer';
import { copyVersions, stateHash } from './state';
import { verifyRow } from './mac';
import type { Row, RowVersions, StateRow } from './types';

/**
 * What this process last verified or signed (L03 §5.14 "Verification at load", "Freshness";
 * adv-m3 tools #2). The load sets it from a `guardrail_state` it verified against the anchor, and
 * every covered write this process commits advances it. Decisions verify each covered row they
 * read against it — MAC **and** `(key, ver)` equal to the version recorded here — so a row changed
 * in the database after the load (a raised budget, an `allow_unsandboxed = 1`, a re-enabled tool, a
 * copied old signed row) is never honoured, whatever `guardrail_state` now says on disk. With the
 * anchor unreadable the rows are verified by MAC only (every mode is capped at `ask` then). The
 * covered values of every row verified or signed are kept too, so a `default` row that fails is
 * read as the narrower of found, default and the last verified value (a disabled tool stays
 * disabled, a lowered budget stays lowered) until the load resets it.
 */

export type StateColumns = Pick<
  StateRow,
  'kill_engaged' | 'engaged_at' | 'engaged_by' | 'review_pending'
>;

export type TrustedSnapshot =
  | {
      mode: 'versions';
      epoch: number;
      versions: RowVersions;
      state: StateColumns;
      /** `stateHash` of the whole `guardrail_state` row. */
      hash: string;
    }
  | { mode: 'mac_only' };

export interface Trusted {
  get(): TrustedSnapshot | null;
  /** From a verified state, or from the state a committed covered write produced. */
  fromState(state: Omit<StateRow, 'mac'>): void;
  macOnly(): void;
  /** Forget everything (a sealing step replaced the rows). */
  clear(): void;
  /** The covered values last verified or signed for `(table, key)` in this process. */
  known(table: string, key: string): Row | undefined;
  remember(table: string, key: string, row: Row): void;
  forget(table: string, key: string): void;
  /**
   * True when `mac` verifies for the row and, unless only MACs can be checked, its version is the
   * one recorded for `(table, key)`. `false` before any load and when the key is not recorded.
   */
  verify(
    table: string,
    key: string,
    canonical: Buffer,
    mac: string,
    keyFor: (id: string) => Buffer | undefined,
  ): boolean;
}

export function createTrusted(): Trusted {
  let snapshot: TrustedSnapshot | null = null;
  const values = new Map<string, Row>();
  const id = (table: string, key: string) => `${table}\u0000${key}`;
  return {
    get: () => snapshot,
    known: (table, key) => values.get(id(table, key)),
    remember(table, key, row) {
      values.set(id(table, key), { ...row });
    },
    forget(table, key) {
      values.delete(id(table, key));
    },
    fromState(state) {
      snapshot = {
        mode: 'versions',
        epoch: state.epoch,
        hash: stateHash(state),
        versions: copyVersions(state.row_versions),
        state: {
          kill_engaged: state.kill_engaged,
          engaged_at: state.engaged_at,
          engaged_by: state.engaged_by,
          review_pending: state.review_pending,
        },
      };
    },
    macOnly() {
      snapshot = { mode: 'mac_only' };
    },
    clear() {
      snapshot = null;
      values.clear();
    },
    verify(table, key, canonical, mac, keyFor) {
      if (snapshot === null) return false;
      const ver = verifyRow(mac, keyFor, table, key, canonical);
      if (ver === null) return false;
      if (snapshot.mode === 'mac_only') return true;
      return snapshot.versions[table]?.[key] === ver;
    },
  };
}
