import { constants, type Dirent } from 'node:fs';
import { lstat, open, opendir, readlink, realpath, type FileHandle } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { realpathDeep } from '../workspace';
import { KodaError } from '../kernel';

/** Walk every directory, including hidden ones and dependencies. Never let an ignore file
 * define the sandbox boundary. A partial inventory must not be accepted as complete. */
export async function walkRoots(
  roots: readonly string[],
  visit: (path: string, entry: Dirent) => void | Promise<void>,
) {
  const stack = [...roots];
  const visited = new Set<string>();
  while (stack.length > 0) {
    const dir = stack.pop();
    if (!dir || visited.has(dir)) continue;
    visited.add(dir);
    try {
      await withVerified(dir, true, async (_fh, ref) => {
        for await (const entry of await opendir(ref)) {
          const path = join(dir, entry.name);
          if (entry.isDirectory()) stack.push(path);
          try {
            await visit(path, entry);
          } catch (error) {
            if (!missing(error)) throw error;
          }
        }
      });
    } catch (error) {
      if (!missing(error)) throw error;
    }
  }
}

export function missing(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

export function under(path: string, roots: readonly string[]) {
  return roots.some((root) => path === root || path.startsWith(root + sep));
}

/** The ancestors of a temp directory may themselves be OS aliases (/var on macOS). */
export async function scanRoots(roots: readonly string[]) {
  const out = new Set<string>();
  for (const raw of roots) {
    const path = resolve(raw);
    const stat = await lstat(path).catch((error: unknown) => {
      if (!missing(error)) throw error;
    });
    if (stat && !stat.isDirectory()) throw new KodaError('guardrail.scope_race');
    out.add(await realpathDeep(path));
  }
  return [...out];
}

const { O_RDONLY, O_NOFOLLOW, O_DIRECTORY, O_NONBLOCK } = constants;

export async function withVerified<T>(
  path: string,
  directory: boolean,
  fn: (fh: FileHandle, ref: string) => Promise<T>,
): Promise<T> {
  const flags = O_RDONLY | O_NOFOLLOW | O_NONBLOCK | (directory ? O_DIRECTORY : 0);
  const fh = await open(path, flags);
  try {
    const ref = process.platform === 'linux' ? `/proc/self/fd/${fh.fd}` : path;
    const resolved = ref === path ? await realpath(path) : await readlink(ref);
    const st = await fh.stat();
    const now = await lstat(path);
    if (
      resolved !== path ||
      now.ino !== st.ino ||
      now.dev !== st.dev ||
      (directory ? !st.isDirectory() : !st.isFile())
    ) {
      throw new KodaError('guardrail.scope_race');
    }
    return await fn(fh, ref);
  } finally {
    await fh.close();
  }
}
