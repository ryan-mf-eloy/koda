import { readlinkSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { ProbeRunner } from '../../processes';

/** The path of the program of a process. Null: no such process, or the system does not say. */
export type ProgramOf = (pid: number) => Promise<string | null>;

const LOCK = 'SingletonLock';
/** What Chromium leaves beside the lock. Each is a link. */
const LINKS = [LOCK, 'SingletonCookie', 'SingletonSocket'];
const BROWSER =
  /^(?:chrome|chromium|google[ -]chrome|headless_shell|microsoft[ -]edge|msedge)(?:\W|$)/i;

/**
 * Whether a browser has the profile (R4526). On POSIX, Chromium leaves the link `SingletonLock` to
 * `<host>-<pid>`. The folder belongs to this Core alone, so the lock counts only while a browser runs
 * here with that number. Any other one is removed: the host name of a computer can change, and then
 * Chromium refuses the lock of a dead browser for good.
 */
export async function lockedByBrowser(dir: string, programOf: ProgramOf): Promise<boolean> {
  let target: string;
  try {
    target = readlinkSync(join(dir, LOCK));
  } catch {
    return false;
  }
  const pid = Number(target.slice(target.lastIndexOf('-') + 1));
  const program = Number.isSafeInteger(pid) && pid > 0 ? await programOf(pid) : null;
  if (program !== null && BROWSER.test(basename(program))) return true;
  for (const name of LINKS) await rm(join(dir, name), { force: true });
  return false;
}

/** Windows has no such link. There Chromium holds an open file, which ends with its process. */
export function programOf(platform: NodeJS.Platform, probe: ProbeRunner): ProgramOf {
  return async (pid) => {
    if (platform === 'linux') {
      try {
        return readlinkSync(`/proc/${pid}/exe`);
      } catch {
        return null;
      }
    }
    if (platform !== 'darwin') return null;
    const { exitCode, stdout } = await probe.run('/bin/ps', ['-o', 'comm=', '-p', `${pid}`], 2_000);
    return exitCode === 0 ? stdout.trim() || null : null;
  };
}
