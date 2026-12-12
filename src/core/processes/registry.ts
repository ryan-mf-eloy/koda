import type { Clock, Logger } from '../kernel';
import type { GroupKiller } from './kill-tree';
import type { ProcInfo, ProcessRegistry } from './ports';
import type { ProcessRows } from './rows';

/**
 * `ProcessRegistry` (L06 §6.1 step 1, AC 19 reap half): what a previous boot left running. A
 * group is signalled only when its pid is alive **and** reports the start time the row recorded,
 * so a pid the OS has since given to an unrelated process is never touched. Windows children die
 * with the old Core's tree, so there only the rows are closed.
 */
export function createProcessRegistry(deps: {
  rows: ProcessRows;
  clock: Clock;
  logger: Logger;
  platform: NodeJS.Platform;
  procInfo: ProcInfo;
  killer: GroupKiller;
}): ProcessRegistry {
  const { rows, clock, procInfo } = deps;
  return {
    liveFromOtherBoots: (bootId) => rows.openFromOtherBoots(bootId),
    markEnded: (id, exitCode) => rows.end(id, exitCode, clock.now()),
    async reapOrphans(bootId, graceMs = 5_000) {
      const reaped: string[] = [];
      const skipped: string[] = [];
      const stops: Promise<unknown>[] = [];
      for (const row of rows.openFromOtherBoots(bootId)) {
        const sameProcess =
          deps.platform !== 'win32' &&
          row.procStartTime !== null &&
          procInfo.pidAlive(row.pid) &&
          procInfo.startTime(row.pid) === row.procStartTime;
        if (sameProcess) {
          reaped.push(row.id);
          stops.push(deps.killer.stop(row.pgid ?? row.pid, graceMs));
        } else {
          skipped.push(row.id);
        }
      }
      await Promise.all(stops);
      for (const id of [...reaped, ...skipped]) rows.end(id, null, clock.now());
      if (reaped.length > 0 || skipped.length > 0) {
        deps.logger.info('processes.reaped', { reaped: reaped.length, closed: skipped.length });
      }
      return { reaped, skipped };
    },
  };
}
