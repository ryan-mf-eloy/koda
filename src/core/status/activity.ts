import type { Activity } from '@koda/contracts/host-bridge';
import type { Db } from '../db';

/**
 * L01 §5.5 `Activity` from the run table: the tray, `system.activity` and the quit gate read it.
 * Terminals and computer use belong to later milestones (L20, L23) and are honestly 0 / false;
 * `keepAwake` follows `runningRuns` (the remote-server and host-link terms are M10's).
 */
export function createRunActivity(deps: { db: Pick<Db, 'conn'> }): () => Activity {
  const counts = deps.db.conn.prepare(
    `select coalesce(sum(status = 'running'), 0) as running,
            coalesce(sum(status in ('waiting_approval', 'waiting_input')), 0) as waiting,
            coalesce(sum(status = 'queued'), 0) as queued,
            coalesce(sum(status = 'held'), 0) as held
       from runs where status in ('queued', 'running', 'waiting_approval', 'waiting_input', 'held')`,
  );
  return () => {
    const row = counts.get() as { running: number; waiting: number; queued: number; held: number };
    return {
      runningRuns: row.running,
      waitingRuns: row.waiting,
      queuedRuns: row.queued,
      heldRuns: row.held,
      activeTerminals: 0,
      activeComputerUse: false,
      keepAwake: row.running > 0,
    };
  };
}
