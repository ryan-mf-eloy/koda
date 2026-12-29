import { promises as fsp, type Stats } from 'node:fs';
import { join } from 'node:path';
import type { DirEntry, DirPage } from '../ports';
import { NO_IGNORE, parseGitignore, type IgnoreMatcher } from './gitignore';
import { visible } from './review';
import { readFileVerified } from './fs-ops';
import { toStat, withDir, type FsEnv } from './verified';

/** `listDir` (L08 §5.7, L09 §5.9 step 6): `lstat` only, never follows a link. */

export const WALK_CAP = 10_000;

export interface ListOpts {
  depth: number;
  hidden: boolean;
  limit: number;
  cursor?: string;
}

async function ignoreText(env: FsEnv, dir: string, name: string) {
  // An alias may be a pending instruction. Ignore rules require the same reviewed bytes as a read.
  const file = await readFileVerified(env, join(dir, name)).catch(() => null);
  return file ? Buffer.from(file.bytes).toString('utf8') : '';
}

export async function loadIgnore(env: FsEnv, dir: string): Promise<IgnoreMatcher> {
  const text = await ignoreText(env, dir, '.gitignore');
  return text ? parseGitignore(text) : NO_IGNORE;
}

/** A reviewed helper cannot let a subprocess apply unreadable rules before returning matches. */
export function reviewedSearchFilter(env: FsEnv, root: string) {
  const byDirectory = new Map<string, IgnoreMatcher>();
  return async (name: string) => {
    const parts = name.split('/');
    for (let i = 0; i < parts.length; i += 1) {
      const dir = join(root, ...parts.slice(0, i));
      let ignore = byDirectory.get(dir);
      if (!ignore) {
        const texts = await Promise.all(
          ['.gitignore', '.ignore', '.rgignore'].map((file) => ignoreText(env, dir, file)),
        );
        ignore = parseGitignore(texts.join('\n'));
        byDirectory.set(dir, ignore);
      }
      if (ignore.ignored(parts.slice(i).join('/'), false)) return false;
    }
    return visible(env, join(root, name));
  };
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
    const ignore = await loadIgnore(env, dir.ref);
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
    return pageOf(entries, capped, opts);
  });
}

/** The cursor is the number of entries that were given before. */
export function pageOf(
  entries: readonly DirEntry[],
  capped: boolean,
  opts: Pick<ListOpts, 'cursor' | 'limit'>,
): DirPage {
  const offset = opts.cursor ? Math.max(0, Number.parseInt(opts.cursor, 10) || 0) : 0;
  const items = entries.slice(offset, offset + opts.limit);
  const end = offset + items.length;
  const more = end < entries.length;
  return { items, nextCursor: more ? String(end) : null, truncated: more || capped };
}
