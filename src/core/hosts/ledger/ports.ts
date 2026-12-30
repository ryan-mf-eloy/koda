import type { Db, WriteTx } from '../../db';
import type { SyncRows } from '../link/sync-row';

/** What the copy of the ledger of a host needs (L21 §5.12). */
export interface LedgerDeps {
  db: Db;
  sync: SyncRows;
  /** Checks every row and stores what is good. `unknown`: rows whose run is not here yet. */
  mirrorUsage(
    tx: WriteTx,
    hostId: string,
    rows: readonly unknown[],
    options: { last: boolean },
  ): { unknown: number };
}

/** An event of a log as the host sent it, before any check of its content. */
export interface SessionEventInput {
  type: string;
  payload: unknown;
}
