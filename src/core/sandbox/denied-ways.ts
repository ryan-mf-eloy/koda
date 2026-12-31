import { lstatSync, readlinkSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readlink, rename, symlink } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { missing, under, withVerified } from './scan';

/**
 * The links on the way to denied paths (L09 §5.9, R5346). The library holds the folders above a
 * denied path, and it can hold no link: a command that takes one away would hide from the next one
 * where the path really is. Such a link is put back.
 */

export interface HeldLinks {
  roots: readonly string[];
  /** Where each one leads, by its path. */
  links: ReadonlyMap<string, string>;
}

/** The system follows no more than this. */
const MOST_LINKS = 40;

function targetOf(path: string): string | null | undefined {
  try {
    return lstatSync(path).isSymbolicLink() ? readlinkSync(path) : null;
  } catch {
    return undefined;
  }
}

export function linksOnTheWay(entries: readonly string[], roots: readonly string[]): HeldLinks {
  const links = new Map<string, string>();
  const seen = new Map<string, ReturnType<typeof targetOf>>();
  for (const entry of new Set(entries)) {
    let at: string = sep;
    let rest = resolve(entry).split(sep).filter(Boolean);
    for (let followed = 0; rest.length > 0 && followed <= MOST_LINKS;) {
      const next = join(at, rest[0] ?? '');
      rest = rest.slice(1);
      if (!seen.has(next)) seen.set(next, targetOf(next));
      const target = seen.get(next);
      if (target === undefined) break;
      if (target === null) {
        at = next;
        continue;
      }
      followed += 1;
      if (under(next, roots)) links.set(next, target);
      // What follows a link is told from where it leads, one name after another.
      if (target.startsWith(sep)) at = sep;
      rest = [...target.split(sep).filter((name) => name && name !== '.'), ...rest];
    }
  }
  return { roots, links };
}

/** What a command left in the place of something is kept beside it. */
async function putAside(ref: string, name: string) {
  const beside = await mkdtemp(join(ref, '.koda-quarantine-'));
  await rename(join(ref, name), join(beside, 'metadata'));
}

const kindOf = (path: string) =>
  lstat(path).catch((error: unknown) => {
    if (!missing(error)) throw error;
  });

/** Makes a folder below a root again. Each step is taken inside the folder that was checked. */
async function folder(path: string, roots: readonly string[]): Promise<void> {
  if (roots.includes(path) || !under(path, roots)) return;
  await folder(dirname(path), roots);
  await withVerified(dirname(path), true, async (_fh, ref) => {
    const stat = await kindOf(join(ref, basename(path)));
    if (stat?.isDirectory()) return;
    if (stat) await putAside(ref, basename(path));
    await mkdir(join(ref, basename(path)));
  });
}

export async function putBack({ links, roots }: HeldLinks): Promise<void> {
  for (const [path, target] of links) {
    if ((await readlink(path).catch(() => null)) === target) continue;
    try {
      await folder(dirname(path), roots);
      await withVerified(dirname(path), true, async (_fh, ref) => {
        if (await kindOf(join(ref, basename(path)))) await putAside(ref, basename(path));
        await symlink(target, join(ref, basename(path)));
      });
    } catch (error) {
      // The whole folder of the command is gone.
      if (!missing(error)) throw error;
    }
  }
}
