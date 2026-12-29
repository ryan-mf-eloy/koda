import { execFileSync } from 'node:child_process';

/** Whether a process has ended, also when nobody has asked for its result yet. */
export function gone(pid: number): boolean {
  try {
    return execFileSync('ps', ['-o', 'stat=', '-p', String(pid)])
      .toString()
      .startsWith('Z');
  } catch {
    return true;
  }
}
