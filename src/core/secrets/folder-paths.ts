import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import * as nodePath from 'node:path';

/**
 * Path rules of folder trust (L03 §5.13): realpath + NFC without a trailing separator, the
 * folders that can never be trusted, and the project config files a trust dialog shows.
 */

export type PathApi = typeof nodePath.posix;

export function pathApi(platform: string): PathApi {
  return platform === 'win32' ? nodePath.win32 : nodePath.posix;
}

/** Realpath, NFC, no trailing separator; `undefined` when the path does not exist. */
export function canonical(path: string, api: PathApi): string | undefined {
  let real: string;
  try {
    real = realpathSync.native(path);
  } catch {
    return undefined;
  }
  return stripTrailing(real.normalize('NFC'), api);
}

/**
 * `path` as it resolves on disk, for a containment test: absolute only; walked one segment at a
 * time as the OS does, so every existing prefix is realpath'd before the next `..` applies (a link
 * inside a trusted folder resolves to where it points, `<link>/..` to the link target's parent)
 * and missing segments are appended as written; NFC, no trailing separator. `undefined` for a
 * relative path.
 */
export function resolvedForCheck(path: string, api: PathApi): string | undefined {
  if (!api.isAbsolute(path)) return undefined;
  const root = api.parse(path).root;
  let current = canonical(root, api) ?? root;
  const separators = api === nodePath.win32 ? /[\\/]/ : /\//;
  for (const segment of path.slice(root.length).split(separators)) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      current = api.dirname(current);
      continue;
    }
    const next = api.join(current, segment);
    current = canonical(next, api) ?? next;
  }
  return stripTrailing(current.normalize('NFC'), api);
}

export function stripTrailing(path: string, api: PathApi): string {
  const root = api.parse(path).root;
  let out = path;
  while (out.length > root.length && (out.endsWith('/') || out.endsWith(api.sep))) {
    out = out.slice(0, -1);
  }
  return out;
}

/** `child` is `parent` or lies under it (case-insensitive on Windows). */
export function isWithin(parent: string, child: string, api: PathApi): boolean {
  const fold = (p: string) => (api === nodePath.win32 ? p.toLowerCase() : p);
  const a = fold(parent);
  const b = fold(child);
  if (a === b) return true;
  const prefix = a.endsWith(api.sep) ? a : a + api.sep;
  return b.startsWith(prefix);
}

const POSIX_SYSTEM = ['/etc', '/usr', '/System', '/Library', '/private/etc', '/bin', '/sbin'];

function windowsSystem(path: string): boolean {
  const lower = path.toLowerCase();
  return /^[a-z]:\\windows(\\|$)/.test(lower) || /^[a-z]:\\program files[^\\]*(\\|$)/.test(lower);
}

/**
 * Folders that cannot be trusted (§5.13): the filesystem root, the home directory itself or any
 * folder above it, the Koda data dir (inside it or above it, since trust covers descendants) and
 * the system folders. L09's denylist joins at M3.
 */
export function isForbiddenFolder(
  path: string,
  context: { home: string; dataDirs: readonly string[]; api: PathApi },
): boolean {
  const { api } = context;
  if (api.parse(path).root === path) return true;
  if (isWithin(path, context.home, api)) return true;
  for (const dataDir of context.dataDirs) {
    if (isWithin(path, dataDir, api) || isWithin(dataDir, path, api)) return true;
  }
  if (api === nodePath.win32) return windowsSystem(path);
  return POSIX_SYSTEM.some((dir) => isWithin(dir, path, api));
}

/** Project config files a trust dialog shows (§5.13), relative to the folder. */
export const PROJECT_CONFIG_ENTRIES = [
  'AGENTS.md',
  'CLAUDE.md',
  '.mcp.json',
  '.agents/skills/',
  '.claude/skills/',
  '.koda/',
] as const;

const MAX_LISTED = 2_000;

/** Relative file names under `dir`, sorted, at most `MAX_LISTED`; links are not followed. */
function listFiles(dir: string, api: PathApi): string[] {
  const out: string[] = [];
  const walk = (current: string, prefix: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (out.length >= MAX_LISTED) return;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(api.join(current, entry.name), rel);
      else if (entry.isFile()) out.push(rel);
    }
  };
  walk(dir, '');
  return out.sort();
}

/**
 * The config entries present in `folder` and the sha256 of what they hold (`config_hash`):
 * file contents, and for a directory the names and contents of the files under it.
 */
export function projectConfig(
  folder: string,
  api: PathApi,
): { configFiles: string[]; configHash: string | null } {
  const hash = createHash('sha256');
  const found: string[] = [];
  for (const entry of PROJECT_CONFIG_ENTRIES) {
    const full = api.join(folder, entry);
    if (!existsSync(full)) continue;
    const stat = statSync(full);
    if (entry.endsWith('/') ? !stat.isDirectory() : !stat.isFile()) continue;
    found.push(entry);
    hash.update(`${entry}\0`);
    if (stat.isFile()) {
      hash.update(readFileSync(full));
    } else {
      for (const file of listFiles(full, api)) {
        hash.update(`${file}\0`);
        hash.update(readFileSync(api.join(full, file)));
      }
    }
    hash.update('\0');
  }
  return { configFiles: found, configHash: found.length > 0 ? hash.digest('hex') : null };
}
