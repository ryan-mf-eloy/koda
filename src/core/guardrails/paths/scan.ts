import { readdirSync, realpathSync, statSync, type Dirent } from 'node:fs';
import { basename, join } from 'node:path';
import type { ScanHow } from '../decide/types';
import { isSensitiveName } from './patterns';
import { isWithin } from './scope';

export const SCAN_CAP = 10_000;

/** What a link leads to, for a reader that opens it. */
function behind(link: string): { real: string; folder: boolean } | null {
  try {
    return { real: realpathSync(link), folder: statSync(link).isDirectory() };
  } catch {
    return null; // it leads nowhere
  }
}

/**
 * §5.7.3 glob rule: is there a sensitive-pattern file under `dir`, for a reader that gets to it as
 * `how` says? Capped. `over_cap` also says that what the reader reads cannot be told: a link to a
 * folder elsewhere, or a name that the shell would hand on as an option. A file has nothing below.
 */
export function scanSensitive(dir: string, how: ScanHow = {}): 'none' | 'found' | 'over_cap' {
  let seen = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop() ?? '';
    let entries: Dirent[];
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (++seen > SCAN_CAP) return 'over_cap';
      const { name } = entry;
      if (isSensitiveName(name)) return 'found';
      if (how.glob && name.startsWith('-')) return 'over_cap';
      const child = join(current, name);
      if (entry.isSymbolicLink() && (how.glob || how.follow)) {
        const target = behind(child);
        if (target?.folder && how.follow && !isWithin(target.real, dir, false)) return 'over_cap';
        if (target && !target.folder && isSensitiveName(basename(target.real))) return 'found';
      }
      if (entry.isDirectory() && name !== '.git' && name !== 'node_modules') stack.push(child);
    }
  }
  return 'none';
}

/** The entries below `dir` with `/`, links not followed. Nothing over the cap. */
export function namesUnder(dir: string): string[] {
  const out: string[] = [];
  const stack = [''];
  while (stack.length > 0) {
    const current = stack.pop() ?? '';
    let entries: Dirent[];
    try {
      entries = readdirSync(join(dir, current), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const { name } = entry;
      const path = current === '' ? name : `${current}/${name}`;
      if (out.push(path) > SCAN_CAP) return [];
      if (entry.isDirectory() && name !== '.git' && name !== 'node_modules') stack.push(path);
    }
  }
  return out;
}
