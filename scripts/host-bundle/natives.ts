/**
 * The native modules of the Core for Linux hosts, compiled on Debian 11 (Dockerfile) with the
 * headers of the Node that the bundle carries. The container has no network while it compiles.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Entry } from './archive.ts';
import { locate } from './trace.ts';

const IMAGE = 'koda-host-build';
export const MODULES = [
  { name: 'better-sqlite3', file: 'better_sqlite3.node', args: '--force_build=1' },
  { name: 'node-pty', file: 'pty.node', args: '' },
];

function docker(...args: string[]) {
  const { status, error } = spawnSync('docker', args, { stdio: ['ignore', 'inherit', 'inherit'] });
  if (error) throw error;
  if (status !== 0) throw new Error('docker ' + String(args[0]) + ' failed');
}

/** Everything that decides the result. The same key means the same bytes. */
function keyOf(root: string, node: string): string {
  const hash = createHash('sha256').update(node.replace(root, ''));
  for (const file of ['Dockerfile', 'natives.ts', 'node.json'])
    hash.update(readFileSync(join(root, 'scripts/host-bundle', file)));
  for (const { name } of MODULES)
    hash.update(readFileSync(join(locate(name, root) ?? '', 'package.json')));
  return hash.digest('hex');
}

/** `node` is the unpacked release of Node: its `include` holds the headers. */
export function compile(root: string, node: string, work: string): Entry[] {
  const copied = join(work, 'node_modules');
  const answer = () =>
    MODULES.map(({ name, file }) => ({
      path: `app/node_modules/${name}/build/Release/${file}`,
      data: readFileSync(join(copied, name, 'build/Release', file)),
      executable: false,
    }));
  const key = keyOf(root, node);
  const kept = join(work, 'key');
  if (existsSync(kept) && readFileSync(kept, 'utf8') === key) return answer();
  rmSync(work, { recursive: true, force: true });
  mkdirSync(copied, { recursive: true });
  const take = (name: string, from: string, to: string) => {
    const folder = locate(name, from);
    if (folder === undefined) throw new Error(name + ' is not installed');
    cpSync(folder, to, {
      recursive: true,
      filter: (path) =>
        !/\/(?:build|prebuilds|node_modules)(?:\/|$)/.test(path.slice(folder.length)),
    });
    return folder;
  };
  for (const { name } of MODULES) {
    const from = take(name, root, join(copied, name));
    take('node-addon-api', from, join(copied, name, 'node_modules', 'node-addon-api'));
  }
  const gyp = locate('node-gyp', root) ?? gypOfStore(root);
  const script = [
    'set -eu',
    'export HOME=/tmp PATH=/node/bin:$PATH',
    ...MODULES.flatMap(({ name, file, args }) => [
      `cd /work/node_modules/${name}`,
      `node ${gyp.replace(root, '/repo')}/bin/node-gyp.js rebuild --release --nodedir=/node -j 4 ${args}`,
      `strip --strip-unneeded build/Release/${file}`,
    ]),
  ].join('\n');
  docker('build', '--network', 'host', '-t', IMAGE, join(root, 'scripts/host-bundle'));
  docker(
    ...[
      'run',
      '--rm',
      '--network',
      'none',
      '--user',
      `${process.getuid?.()}:${process.getgid?.()}`,
    ],
    ...['-v', `${work}:/work`, '-v', `${node}:/node:ro`, '-v', `${root}:/repo:ro`],
    ...[IMAGE, 'sh', '-c', script],
  );
  writeFileSync(kept, key);
  return answer();
}

/** electron-builder brings node-gyp along, so it is in the store of pnpm and not at the top. */
function gypOfStore(root: string): string {
  const builder = locate('electron-builder', root);
  const lib = builder && locate('app-builder-lib', builder);
  const rebuild = lib && locate('@electron/rebuild', lib);
  const gyp = rebuild && locate('node-gyp', rebuild);
  if (!gyp || !existsSync(gyp)) throw new Error('node-gyp is not installed');
  return gyp;
}
