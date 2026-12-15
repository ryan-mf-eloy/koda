import { execFile } from 'node:child_process';
import type { Clock } from '../kernel';
import type { ProcInfo } from './ports';

/**
 * Signalling a whole process group (L06 AC 9, L08 AC 11). POSIX children are spawned `detached`,
 * so each leads its own group (`pgid = pid`) and `kill(-pgid)` reaches grandchildren too.
 * Windows has no groups: `taskkill /T /F` ends the tree (`m3-verify`: Job Objects need a native
 * binding Node does not ship; see docs/testing/verify-log.md).
 */

export type GroupSignal = 'SIGTERM' | 'SIGKILL';

/** How often a stop checks whether the group is gone. */
const POLL_MS = 50;

export interface GroupKiller {
  signal(pgid: number, signal: GroupSignal): void;
  /** SIGTERM, then SIGKILL once `graceMs` passed with a member alive; resolves when none is. */
  stop(pgid: number, graceMs: number): Promise<{ escalated: boolean }>;
}

export function createGroupKiller(deps: {
  clock: Clock;
  procInfo: ProcInfo;
  platform: NodeJS.Platform;
}): GroupKiller {
  const { clock, procInfo, platform } = deps;

  function signal(pgid: number, sig: GroupSignal): void {
    if (platform === 'win32') {
      // Both signals end the tree on Windows: there is no graceful group signal to send.
      execFile('taskkill', ['/PID', String(pgid), '/T', '/F'], { windowsHide: true }, () => {});
      return;
    }
    try {
      process.kill(-pgid, sig);
    } catch {
      // ESRCH: the group is already gone.
    }
  }

  function stop(pgid: number, graceMs: number): Promise<{ escalated: boolean }> {
    return new Promise((resolve) => {
      const start = clock.now();
      let escalated = false;
      signal(pgid, 'SIGTERM');
      const tick = () => {
        if (!procInfo.groupAlive(pgid)) {
          resolve({ escalated });
          return;
        }
        if (!escalated && clock.now() - start >= graceMs) {
          escalated = true;
          signal(pgid, 'SIGKILL');
        }
        clock.setTimer(POLL_MS, tick);
      };
      tick();
    });
  }

  return { signal, stop };
}
