import { promises as fsp, type Stats } from 'node:fs';
import { join } from 'node:path';
import type { DirEntry, DirPage } from '../ports';
import { NO_IGNORE, parseGitignore, type IgnoreMatcher } from './gitignore';
import { visible } from './review';
import { toStat, withDir, type FsEnv } from './verified';

/** `listDir` (L08 §5.7, L09 §5.9 step 6): `lstat` only, never follows a link. */

const WALK_CAP = 10_000;

export interface ListOpts {
  depth: number;
  hidden: boolean;
  limit: number;
  cursor?: string;
}

export async function loadIgnore(dir: string): Promise<IgnoreMatcher> {
  const text = await fsp.readFile(join(dir, '.gitignore'), 'utf8').catch(() => null);
  return text === null ? NO_IGNORE : parseGitignore(text);
}

/** Walks `base` (an already verified directory reference) breadth-first up to `depth`. */
export async function walk(
  base: string,
  opts: {
    depth: number;
    hidden: boolean;
    ignore: IgnoreMatcher;
    cap: number;
    visible?: (name: string, stat: Stats) => Promise<boolean>;
  },
): Promise<{ entries: DirEntry[]; capped: boolean }> {
  const entries: DirEntry[] = [];
  let level: string[] = [''];
  for (let d = 1; d <= opts.depth && level.length > 0; d += 1) {
    const next: string[] = [];
    for (const rel of level) {
      const names = (await fsp.readdir(join(base, rel)).catch(() => [] as string[])).sort();
      for (const name of names) {
        if (!opts.hidden && name.startsWith('.')) continue;
        const path = rel === '' ? name : `${rel}/${name}`;
        const st = await fsp.lstat(join(base, path)).catch(() => null);
        if (!st) continue;
        const stat = toStat(st);
        if (opts.ignore.ignored(path, stat.kind === 'dir')) continue;
        if (opts.visible && !(await opts.visible(path, st))) continue;
        entries.push({ name: path, kind: stat.kind, size: stat.size, mtimeMs: stat.mtimeMs });
        if (entries.length >= opts.cap) return { entries, capped: true };
        if (stat.kind === 'dir' && name !== '.git') next.push(path);
      }
    }
    level = next;
  }
  return { entries, capped: false };
}

export async function listDirVerified(env: FsEnv, path: string, opts: ListOpts): Promise<DirPage> {
  return withDir(env, path, 'read', async (dir) => {
    const ignore = await loadIgnore(dir.ref);
    const depth = Math.min(5, Math.max(1, opts.depth));
    const { entries, capped } = await walk(dir.ref, {
      depth,
      hidden: opts.hidden,
      ignore,
      cap: WALK_CAP,
      ...(env.review
        ? { visible: (name: string, stat: Stats) => visible(env, join(dir.real, name), stat) }
        : {}),
    });
    const offset = opts.cursor ? Math.max(0, Number.parseInt(opts.cursor, 10) || 0) : 0;
    const items = entries.slice(offset, offset + opts.limit);
    const end = offset + items.length;
    const more = end < entries.length;
    return { items, nextCursor: more ? String(end) : null, truncated: more || capped };
  });
}
