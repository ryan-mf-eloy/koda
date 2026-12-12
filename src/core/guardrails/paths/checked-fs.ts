import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { KodaError } from '../../kernel';
import { checkScope, type Access } from './resolve';
import { components, isWithin, type ScopeRoots } from './scope';

/**
 * Steps 4–6 of L09 §5.9 on the local POSIX file system: open with `O_NOFOLLOW`, re-resolve the
 * handle (`/proc/self/fd/N` on Linux; a fresh realpath elsewhere) and compare `dev`/`ino` with a
 * fresh `lstat`; write through an `O_EXCL` temp file and rename (a hard-linked target keeps its
 * other link's content); list with `lstat` only. Windows uses the platform layer (L01).
 */

export interface CheckedFsOptions {
  scope: ScopeRoots;
  /** `restrictToOutputDir` or a read: roots are enforced; the denylist always is. */
  enforceScope: boolean;
  /** A unique temp-file suffix (from `kernel/ids`). */
  tempSuffix: () => string;
  /** Test seam: runs between the scope check and the open (fault injection for AC 12). */
  beforeOpen?: (abs: string) => void;
}

const race = (detail: string) => new KodaError('guardrail.scope_race', { detail });

/**
 * `checked-fs` is POSIX-only (`O_NOFOLLOW`, `/proc/self/fd`, `/` paths) and exported: on Windows
 * a call would run steps 4–6 with the wrong semantics, so it refuses (`core.internal`, a wiring
 * error) and the caller uses the platform layer (L01). `platform` is a test seam.
 */
export function assertPosix(platform: NodeJS.Platform = process.platform): void {
  if (platform === 'win32') {
    throw new KodaError('core.internal', { detail: 'checked-fs is POSIX-only' });
  }
}

function handlePath(fd: number, expected: string): string {
  if (process.platform === 'linux') return readlinkSync(`/proc/self/fd/${fd}`);
  return realpathSync.native(expected);
}

function verifyHandle(fd: number, abs: string, access: Access, options: CheckedFsOptions): void {
  const resolved = handlePath(fd, abs);
  const ci = options.scope.caseInsensitive;
  if (!isWithin(resolved, abs, ci) || !isWithin(abs, resolved, ci)) throw race('handle_moved');
  try {
    checkScope(resolved, options.scope, access, options.enforceScope);
  } catch {
    throw race('handle_left_scope');
  }
  const held = fstatSync(fd);
  const fresh = lstatSync(abs);
  if (held.dev !== fresh.dev || held.ino !== fresh.ino) throw race('inode_changed');
}

function openVerified(
  abs: string,
  flags: number,
  access: Access,
  options: CheckedFsOptions,
): number {
  checkScope(abs, options.scope, access, options.enforceScope);
  options.beforeOpen?.(abs);
  let fd: number;
  try {
    fd = openSync(abs, flags | constants.O_NOFOLLOW);
  } catch (error) {
    if ((error as { code?: string }).code === 'ELOOP') throw race('symlink_final');
    throw error;
  }
  try {
    verifyHandle(fd, abs, access, options);
    return fd;
  } catch (error) {
    closeSync(fd);
    throw error;
  }
}

/** Reads a file whose realpath `abs` passed steps 1–3. */
export function readChecked(abs: string, options: CheckedFsOptions): Buffer {
  assertPosix();
  const fd = openVerified(abs, constants.O_RDONLY, 'read', options);
  try {
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Creates missing directories one component at a time, each verified (step 5). */
export function mkdirChecked(abs: string, options: CheckedFsOptions): void {
  assertPosix();
  const parts = components(abs);
  let current = '';
  for (const part of parts) {
    current = `${current}/${part}`;
    let stat = lstatSafe(current);
    if (!stat) {
      checkScope(current, options.scope, 'write', options.enforceScope);
      mkdirSync(current, { mode: 0o755 });
      stat = lstatSafe(current);
    }
    // `abs` is a realpath (step 2): a symlinked ancestor appearing now is a race.
    if (stat?.isSymbolicLink()) throw race('ancestor_symlink');
    if (!stat?.isDirectory()) throw race('ancestor_not_directory');
  }
}

function lstatSafe(path: string) {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
}

/** Step 5: temp file, fsync, re-verified directory, rename. Never writes the target in place. */
export function writeChecked(abs: string, data: Buffer | string, options: CheckedFsOptions): void {
  assertPosix();
  checkScope(abs, options.scope, 'write', options.enforceScope);
  const dir = dirname(abs);
  mkdirChecked(dir, options);
  const dirFd = openVerified(dir, constants.O_RDONLY | constants.O_DIRECTORY, 'write', options);
  const temp = join(dir, `.koda-tmp-${options.tempSuffix()}`);
  try {
    const fd = openSync(
      temp,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o644,
    );
    try {
      const bytes = typeof data === 'string' ? Buffer.from(data) : data;
      let offset = 0;
      while (offset < bytes.length) offset += writeSync(fd, bytes, offset);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    verifyHandle(dirFd, dir, 'write', options);
    renameSync(temp, abs);
  } catch (error) {
    if (lstatSafe(temp)) unlinkSync(temp);
    throw error;
  } finally {
    closeSync(dirFd);
  }
}

export interface ListedEntry {
  name: string;
  kind: 'file' | 'directory' | 'symlink' | 'other';
  size: number;
}

/** Step 6: listing by `lstat`; symlinks are reported, never followed. */
export function listChecked(abs: string, options: CheckedFsOptions): ListedEntry[] {
  assertPosix();
  const fd = openVerified(abs, constants.O_RDONLY | constants.O_DIRECTORY, 'read', options);
  closeSync(fd);
  return readdirSync(abs).map((name) => {
    const stat = lstatSync(join(abs, name));
    const kind = stat.isSymbolicLink()
      ? 'symlink'
      : stat.isDirectory()
        ? 'directory'
        : stat.isFile()
          ? 'file'
          : 'other';
    return { name, kind, size: stat.size };
  });
}

/** Counts entries under a directory by `lstat`, stopping past `limit` (step 20). */
export function countEntries(abs: string, limit: number): number {
  let count = 0;
  const stack = [abs];
  while (stack.length > 0 && count <= limit) {
    const dir = stack.pop() ?? '';
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      count++;
      if (count > limit) break;
      const child = join(dir, name);
      if (lstatSafe(child)?.isDirectory()) stack.push(child);
    }
  }
  return Math.min(count, limit);
}
