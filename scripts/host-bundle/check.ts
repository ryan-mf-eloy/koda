/**
 * Reads a finished bundle and names everything that must not be in it (L29 §5.6). It looks at the
 * archive and not at the folders it came from, so it also judges one that something else built.
 */
import { readTarGz, readZip, type Listed } from './archive.ts';
import { wanted, type Target } from './files.ts';

/** Debian 11 (L24b §5.29): what the oldest host has. */
const LIMITS = { GLIBC: [2, 31], GLIBCXX: [3, 4, 28], CXXABI: [1, 3, 12] } as const;

function newer(found: string, limit: readonly number[]): boolean {
  const parts = found.split('.').map(Number);
  for (const [i, most] of limit.entries()) {
    const part = parts[i] ?? 0;
    if (part !== most) return part > most;
  }
  return parts.length > limit.length;
}

/** Versions that a program or library asks the system for. An ELF file holds them as text. */
export function tooNew(data: Buffer): string[] {
  if (data.toString('latin1', 0, 4) !== '\x7fELF') return [];
  const asked = new Set(
    data.toString('latin1').match(/\0(?:GLIBC|GLIBCXX|CXXABI)_\d+(?:\.\d+)+(?=\0)/g) ?? [],
  );
  return [...asked]
    .map((name) => name.slice(1))
    .filter((name) => {
      const [kind = '', version = ''] = name.split('_');
      return newer(version, LIMITS[kind as keyof typeof LIMITS]);
    })
    .sort();
}

/**
 * A function of `contracts/rpc` and the clock that tests move (R4472), which a release build drops.
 * The name of the flag stays in comments.
 */
const TEST_HOOKS = ['function contractWithTestHooks(', 'function steeredClock('] as const;

function belongs(path: string, target: Target): boolean {
  if (['LICENSE', 'app/package.json', 'app/resources/catalogue.json.gz'].includes(path))
    return true;
  if (path === (target === 'win32-x64' ? 'bin/node.exe' : 'bin/node')) return true;
  if (path === 'bin/koda-core') return target !== 'win32-x64';
  if (/^app\/(?:chunks\/)?[\w-]+\.js$/.test(path)) return true;
  if (/^app\/resources\/(?:[\w-]+\/)*[\w.-]+\.(?:json|md)$/.test(path)) return true;
  const inside = /^app\/((?:node_modules\/(?:@[\w.-]+\/)?[\w.-]+\/)+)(.+)$/.exec(path);
  if (!inside?.[1] || !inside[2]) return false;
  const name = inside[1].split('node_modules/').at(-1) ?? '';
  return wanted(inside[2], name.slice(0, -1), target);
}

const NEEDED: Record<Target, readonly string[]> = {
  'linux-x64': [
    'bin/node',
    'bin/koda-core',
    'app/core-cli.js',
    'app/node_modules/better-sqlite3/build/Release/better_sqlite3.node',
    'app/node_modules/node-pty/build/Release/pty.node',
    'app/node_modules/sqlite-vec-linux-x64/vec0.so',
  ],
  'win32-x64': [
    'bin/node.exe',
    'app/core-cli.js',
    'app/node_modules/better-sqlite3/prebuilds/win32-x64.node',
    'app/node_modules/node-pty/prebuilds/win32-x64/conpty.node',
    'app/node_modules/sqlite-vec-windows-x64/vec0.dll',
  ],
};

/**
 * Without this program beside Node, macOS counts every child of the Core as the Core itself, and a
 * grant for the screen would go to all of them (R5061, R5062). It is asked by the name of the target,
 * so a bundle for a Mac cannot come without the rule.
 */
export const disclaimProblems = (paths: ReadonlySet<string>, target: string): string[] =>
  target.startsWith('darwin-') && !paths.has('bin/koda-disclaim')
    ? ['missing: bin/koda-disclaim']
    : [];

export function problems(entries: readonly Listed[], target: Target, machine: string): string[] {
  const found: string[] = [];
  const paths = new Set(entries.map((entry) => entry.path));
  if (paths.size !== entries.length) found.push('a path is there twice');
  for (const path of NEEDED[target]) if (!paths.has(path)) found.push('missing: ' + path);
  found.push(...disclaimProblems(paths, target));
  for (const { path, data, kind } of entries) {
    if (kind !== 'file') found.push('not a plain file: ' + path);
    if (path.startsWith('/') || path.split('/').some((part) => ['', '.', '..'].includes(part)))
      found.push('leads out of the folder: ' + path);
    else if (!belongs(path, target)) found.push('does not belong here: ' + path);
    if (
      /^app\/(?:chunks\/)?[\w-]+\.js$/.test(path) &&
      TEST_HOOKS.some((hook) => data.includes(hook))
    )
      found.push('has hooks of the test build: ' + path);
    if (data.includes(machine)) found.push('names a folder of the build machine: ' + path);
    if (target === 'linux-x64')
      for (const version of tooNew(data)) found.push('asks for ' + version + ': ' + path);
  }
  return found.sort();
}

export const read = (archive: Buffer, target: Target) =>
  target === 'win32-x64' ? readZip(archive) : readTarGz(archive);
