import type { Activity } from '@koda/contracts/host-bridge';
import type { Db } from '../db';

/**
 * L01 §5.5 `Activity` from the run table: the tray, `system.activity` and the quit gate read it.
 * Live terminals and live computer sessions participate in the quit decision.
 * `keepAwake` follows `runningRuns` (compose adds the term of the remote server, L24 §5.11).
 */
export function createRunActivity(deps: {
  db: Pick<Db, 'conn'>;
  activeTerminals?: () => number;
  activeComputerUse?: () => boolean;
}): () => Activity {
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
      activeTerminals: deps.activeTerminals?.() ?? 0,
      activeComputerUse: deps.activeComputerUse?.() ?? false,
      keepAwake: row.running > 0,
    };
  };
}
