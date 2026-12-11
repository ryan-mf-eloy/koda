import { isAbsolute, join, parse, relative, sep } from 'node:path';
import { KodaError } from '../kernel';
import type { AgentFs, AgentSettings, FolderTrust } from './ports';
import { slugOf } from './names';

/**
 * Output and extra folders (L10 §5.2, §5.5). Paths are compared after `realpath` of their nearest
 * existing ancestor.
 */

export interface FolderDeps {
  fs: AgentFs;
  settings: AgentSettings;
  trust: FolderTrust;
  /** The data directory (L02 §5.1): never an agent folder. */
  dataDir: string;
}

/** `inner` is `outer` or inside it. */
export function isInside(inner: string, outer: string): boolean {
  const rel = relative(outer, inner);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel) && rel.split(sep)[0] !== '..');
}

/**
 * Directories of the L09 §5.9 path denylist that exist at M1, under the home directory. L09 (M3)
 * owns the full list; until then this covers SSH and GPG keys, cloud and CLI credentials, and the
 * macOS keychains.
 */
const HOME_DENYLIST = [
  '.ssh',
  '.gnupg',
  '.aws',
  '.azure',
  '.kube',
  '.docker',
  join('.config', 'gcloud'),
  join('.config', 'gh'),
  '.claude',
  '.codex',
  join('Library', 'Keychains'),
];

export async function workspaceRoot(deps: FolderDeps): Promise<string> {
  return deps.settings.workspaceFolder() ?? join(await deps.fs.homeDir(), 'Koda');
}

function expandHome(path: string, home: string): string {
  if (path === '~') return home;
  if (path.startsWith('~/') || path.startsWith('~\\')) return join(home, path.slice(2));
  return path;
}

/**
 * §5.2 default output folder `<workspace>/agents/<slug>`: `-2`, `-3`… is appended while the folder
 * is owned by another agent (its output or an extra folder) or exists and is not empty.
 */
export async function defaultOutputDir(
  deps: FolderDeps,
  name: string,
  owned: readonly string[],
): Promise<string> {
  const base = join(await workspaceRoot(deps), 'agents', slugOf(name));
  const ownedReal = new Set(owned.map((p) => deps.fs.resolve(p)));
  const taken = (path: string) =>
    ownedReal.has(deps.fs.resolve(path)) || (deps.fs.exists(path) && !deps.fs.isEmptyDir(path));
  let candidate = base;
  for (let n = 2; taken(candidate); n += 1) candidate = `${base}-${n}`;
  return candidate;
}

export type DirReason = 'dirInvalid' | 'dirForbidden' | 'dirNotWritable';

function invalidDir(reason: DirReason, field: string): KodaError {
  return new KodaError('storage.invalid_dir', { params: { reason, field } });
}

/**
 * §5.5: accepts an output or extra folder and returns its stored form (absolute, `~` expanded,
 * real path of the nearest existing ancestor). `others` are the folders of the other agents.
 * Fails `storage.invalid_dir` (`params.reason`) or `folder.untrusted`.
 */
export async function checkDir(
  deps: FolderDeps,
  input: { path: string; access: 'read' | 'write'; field: string },
  others: readonly string[],
): Promise<string> {
  const home = await deps.fs.homeDir();
  const expanded = expandHome(input.path.trim(), home);
  if (!isAbsolute(expanded)) throw invalidDir('dirInvalid', input.field);
  const real = deps.fs.resolve(expanded);
  const realHome = deps.fs.resolve(home);
  if (real === parse(real).root || real === realHome) throw invalidDir('dirForbidden', input.field);
  const denied = [
    deps.fs.resolve(deps.dataDir),
    ...HOME_DENYLIST.map((d) => deps.fs.resolve(join(home, d))),
  ];
  if (denied.some((d) => isInside(real, d))) throw invalidDir('dirForbidden', input.field);
  for (const other of others) {
    const otherReal = deps.fs.resolve(other);
    if (isInside(real, otherReal) || isInside(otherReal, real)) {
      throw invalidDir('dirForbidden', input.field);
    }
  }
  if (!deps.fs.accessible(real, input.access)) throw invalidDir('dirNotWritable', input.field);
  const workspace = deps.fs.resolve(await workspaceRoot(deps));
  if (!isInside(real, workspace) && !(await deps.trust.isTrusted(real))) {
    throw new KodaError('folder.untrusted', { params: { field: input.field } });
  }
  return real;
}
