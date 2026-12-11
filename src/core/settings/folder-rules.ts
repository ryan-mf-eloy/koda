import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, posix, resolve, win32 } from 'node:path';

/**
 * L26 §5.8: where a workspace folder (and `git.worktreePath`, `git.projectsFolder`) may point.
 * The path must be absolute, exist or be creatable, be writable, and not be the data dir, a
 * system directory or another agent's output folder (nor inside one of them). On this machine,
 * paths are also compared after `realpath` of their nearest existing ancestor (symlinks).
 */

const POSIX_SYSTEM = [
  '/System',
  '/Library',
  '/Applications',
  '/usr',
  '/bin',
  '/sbin',
  '/etc',
  '/dev',
  '/proc',
  '/sys',
  '/boot',
];
const WINDOWS_SYSTEM = [
  'C:\\Windows',
  'C:\\Program Files',
  'C:\\Program Files (x86)',
  'C:\\ProgramData',
];

export interface FolderRuleContext {
  platform: string;
  dataDir: string;
  /** Output folders of every agent (L10). */
  outputFolders: readonly string[];
}

export type FolderProblem =
  'not_absolute' | 'root' | 'system' | 'data_dir' | 'agent_folder' | 'not_writable';

function pathApi(platform: string) {
  return platform === 'win32' ? win32 : posix;
}

/** `child` is `parent` or below it (case-insensitive on Windows). */
function within(platform: string, child: string, parent: string): boolean {
  const api = pathApi(platform);
  const fold = (p: string) => (platform === 'win32' ? p.toLowerCase() : p);
  const rel = api.relative(fold(api.resolve(parent)), fold(api.resolve(child)));
  return rel === '' || (!rel.startsWith('..') && !api.isAbsolute(rel));
}

/**
 * `realpath` of the nearest existing ancestor joined with the rest, so a symlink cannot stand in
 * for the folder it points to. Only meaningful on this machine's platform.
 */
function realish(path: string): string {
  const rest: string[] = [];
  let current = path;
  for (;;) {
    try {
      const real = realpathSync.native(current);
      return rest.length === 0 ? real : join(real, ...rest.reverse());
    } catch {
      const parent = dirname(current);
      if (parent === current) return path;
      rest.push(basename(current));
      current = parent;
    }
  }
}

/** The nearest existing ancestor (or the path itself) is a writable directory. */
function writable(path: string): boolean {
  let current = resolve(path);
  for (;;) {
    try {
      const stat = statSync(current);
      if (!stat.isDirectory()) return false;
      accessSync(current, constants.W_OK);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return false;
    }
    const parent = dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

/** Why `path` is refused, or `null`. Filesystem checks run only on this machine's platform. */
export function folderProblem(path: string, ctx: FolderRuleContext): FolderProblem | null {
  const api = pathApi(ctx.platform);
  if (!api.isAbsolute(path)) return 'not_absolute';
  const resolved = api.resolve(path);
  if (resolved === api.parse(resolved).root) return 'root';
  const local = ctx.platform === process.platform;
  const real = (p: string) => (local ? realish(api.resolve(p)) : api.resolve(p));
  const candidates = local ? [resolved, real(resolved)] : [resolved];
  const inside = (dir: string) => candidates.some((c) => within(ctx.platform, c, dir));
  const system = ctx.platform === 'win32' ? WINDOWS_SYSTEM : POSIX_SYSTEM;
  if (system.some(inside)) return 'system';
  if (inside(ctx.dataDir) || inside(real(ctx.dataDir))) return 'data_dir';
  if (ctx.outputFolders.some((dir) => inside(dir) || inside(real(dir)))) return 'agent_folder';
  if (local && !writable(resolved)) return 'not_writable';
  return null;
}
