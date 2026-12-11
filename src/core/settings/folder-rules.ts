import { accessSync, constants, statSync } from 'node:fs';
import { dirname, posix, resolve, win32 } from 'node:path';

/**
 * L26 §5.8: where a workspace folder (and `git.worktreePath`, `git.projectsFolder`) may point.
 * The path must be absolute, exist or be creatable, be writable, and not be the data dir, a
 * system directory or another agent's output folder (nor inside one of them).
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
  const system = ctx.platform === 'win32' ? WINDOWS_SYSTEM : POSIX_SYSTEM;
  if (system.some((dir) => within(ctx.platform, resolved, dir))) return 'system';
  if (within(ctx.platform, resolved, ctx.dataDir)) return 'data_dir';
  if (ctx.outputFolders.some((dir) => within(ctx.platform, resolved, dir))) return 'agent_folder';
  if (ctx.platform === process.platform && !writable(resolved)) return 'not_writable';
  return null;
}
