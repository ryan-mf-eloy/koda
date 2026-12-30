import type { CancelTimer } from '../../kernel';
import type { AutonomyDeps } from './ports';
import type { AutonomyState } from './state';
import type { Gate } from './gate';

/**
 * The two clocks that a host keeps alone (L24b §5.33.8): the lease of each install, and the time
 * without a desktop after which it deletes what it was trusted with.
 */

/** A timer cannot wait longer than 24 days. */
const LONGEST_MS = 86_400_000;
const LEFT = `select l.run_id from link_runs l join runs r on r.id = l.run_id
  where l.install_id = ? and r.parent_run_id is null
    and r.status in ('queued', 'held', 'running', 'waiting_approval', 'waiting_input')`;

export function createClocks(
  deps: Pick<AutonomyDeps, 'db' | 'clock' | 'vault' | 'engine' | 'logger'>,
  { state, gate }: { state: AutonomyState; gate: Gate },
) {
  const { clock, logger } = deps;
  const left = deps.db.conn.prepare<[string]>(LEFT).pluck();
  let cancel: CancelTimer = () => undefined;
  let stopped = true;

  /** Runs wait for the person. A new lease does not start them again (§5.33.8). */
  function pause(installId: string): void {
    const paused = new Set(state.get('leasePaused') ?? []);
    for (const runId of left.all(installId) as string[]) {
      if (paused.has(runId)) continue;
      try {
        deps.engine.service.pause(runId, 'system');
        paused.add(runId);
      } catch (error) {
        logger.warn('a run could not be paused at the end of its lease', { runId, error });
      }
    }
    state.set({ leasePaused: [...paused] });
  }

  const orphanAt = () => {
    const after = state.get('orphanAfterMs');
    const seen = state.lastDesktopAt();
    return after === undefined || after === null || seen === undefined ? undefined : seen + after;
  };

  function look(): void {
    cancel();
    if (stopped || state.get('enabled') !== true) return;
    const now = clock.now();
    const orphan = orphanAt();
    if (orphan !== undefined && orphan <= now && state.get('orphaned') !== true) {
      // The mark first: a stop in between must not leave installs that fire without a vault.
      state.set({ orphaned: true });
      deps.vault.wipe('orphan_deleted');
      logger.info('no desktop came for too long: the credentials are gone');
    }
    const installs = state.installs();
    for (const install of installs) if (gate.stopOf(install)) pause(install.installId);
    const next = [orphan, ...installs.map(({ leaseUntil }) => leaseUntil)].filter(
      (at): at is number => typeof at === 'number' && at > now,
    );
    if (next.length) cancel = clock.setTimer(Math.min(Math.min(...next) - now, LONGEST_MS), look);
  }

  return {
    look,
    start() {
      stopped = false;
      look();
    },
    stop() {
      stopped = true;
      cancel();
    },
  };
}
