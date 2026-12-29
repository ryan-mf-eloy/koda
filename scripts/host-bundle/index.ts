/**
 * Builds the Core for a host (L29 §5.6, L24b §5.13): Node, the headless Core and its packages.
 *
 *   node --experimental-strip-types scripts/host-bundle/index.ts [linux-x64|win32-x64 …]
 *   node --experimental-strip-types scripts/host-bundle/index.ts --check <archive> <target>
 *
 * It needs a release build (`pnpm build`) and, for Linux, Docker. The result is
 * `out/host/koda-core-<version>-<target>.<tar.gz|zip>` and `out/host/<target>.json` with its size
 * and hash, which a release puts into the build manifest. The first run downloads Node from the
 * place that `node.json` pins.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { TEST_BUILD_MARKER } from '../release-bundle.ts';
import { readTarGz, readZip, tarGz, zip, type Entry } from './archive.ts';
import { problems, read } from './check.ts';
import { filesOf, isProgram, type Target } from './files.ts';
import { compile, MODULES } from './natives.ts';
import { layOut, locate, trace } from './trace.ts';

const root = resolve(import.meta.dirname, '../..');
const out = join(root, 'out/host');
const TARGETS: readonly string[] = ['linux-x64', 'win32-x64'];
const hash = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;

interface Pin {
  url: string;
  size: number;
  sha256: string;
}

/** The archive of Node, from the cache or from its pinned place. */
async function nodeRelease(target: Target): Promise<{ archive: Buffer; name: string }> {
  const pin = json(join(import.meta.dirname, 'node.json'))[target] as Pin;
  const name = basename(new URL(pin.url).pathname);
  const kept = join(out, 'cache', name);
  if (!existsSync(kept)) {
    const answer = await fetch(pin.url, { redirect: 'error' });
    if (!answer.ok) throw new Error(pin.url + ' answered ' + String(answer.status));
    mkdirSync(join(out, 'cache'), { recursive: true });
    writeFileSync(kept, Buffer.from(await answer.arrayBuffer()));
  }
  const archive = readFileSync(kept);
  if (archive.length !== pin.size || hash(archive) !== pin.sha256) {
    rmSync(kept);
    throw new Error(name + ' is not the pinned file. It was deleted.');
  }
  return { archive, name: name.replace(/\.(?:tar\.gz|zip)$/, '') };
}

/** Node itself, its licence and, for the native modules, the folder with its headers. */
async function node(target: Target) {
  const { archive, name } = await nodeRelease(target);
  const windows = target === 'win32-x64';
  const files = windows ? readZip(archive) : readTarGz(archive);
  const take = (from: string, to: string, executable: boolean): Entry => {
    const data = files.find((file) => file.path === `${name}/${from}`)?.data;
    if (!data) throw new Error(from + ' is missing in ' + name);
    return { path: to, data, executable };
  };
  const program = windows
    ? take('node.exe', 'bin/node.exe', true)
    : take('bin/node', 'bin/node', true);
  const headers = join(out, 'node', name);
  if (!windows && !existsSync(join(headers, 'include'))) {
    mkdirSync(headers, { recursive: true });
    execFileSync('tar', ['-xzf', join(out, 'cache', name + '.tar.gz'), '-C', join(out, 'node')]);
  }
  return { headers, entries: [program, take('LICENSE', 'LICENSE', false)] };
}

function launcher(commit: string): Entry {
  const script = [
    '#!/bin/sh',
    '# Starts the Core of this folder with the Node of this folder (L24b §5.13).',
    'here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P) || exit 1',
    `KODA_BUILD_ID=${commit}`,
    'export KODA_BUILD_ID',
    'exec "$here/node" "$here/../app/core-cli.js" "$@"',
    '',
  ].join('\n');
  return { path: 'bin/koda-core', data: Buffer.from(script), executable: true };
}

function application(target: Target, version: string): Entry[] {
  const main = join(root, 'out/main');
  if (!existsSync(main) || existsSync(join(main, TEST_BUILD_MARKER)))
    throw new Error('out/main is not a release build. Run `pnpm build`.');
  const plain = (path: string, from: string): Entry => ({
    path: 'app/' + path,
    data: readFileSync(from),
    executable: false,
  });
  const { files, packages } = trace(main, (name) => locate(name, root) !== undefined);
  const about = { name: 'koda-core', version, type: 'module', private: true };
  const resources = readdirSync(join(root, 'resources'), { recursive: true, encoding: 'utf8' })
    .map((path) => path.replaceAll('\\', '/'))
    .filter((path) => /\.(?:json|gz|md)$/.test(path));
  return [
    {
      path: 'app/package.json',
      data: Buffer.from(JSON.stringify(about) + '\n'),
      executable: false,
    },
    ...files.map((file) => plain(file, join(main, file))),
    ...resources.map((path) => plain('resources/' + path, join(root, 'resources', path))),
    ...layOut(root, packages, target).flatMap(({ at, from }) => {
      const name = at.split('node_modules/').at(-1) ?? '';
      return filesOf(from, name, target).map((path) => ({
        path: `app/${at}/${path}`,
        data: readFileSync(join(from, path)),
        executable: isProgram(path),
      }));
    }),
  ];
}

async function build(target: Target) {
  const version = String(json(join(root, 'package.json'))['version']);
  const commit = git('rev-parse', '--short=12', 'HEAD');
  const seconds = Number(git('log', '-1', '--format=%ct'));
  const { headers, entries } = await node(target);
  const windows = target === 'win32-x64';
  const natives = windows ? [] : compile(root, headers, join(out, 'natives'));
  // `build/` is what this computer compiled for itself. Windows takes the modules of the packages.
  const replaced = MODULES.flatMap(({ name }) =>
    (windows ? ['build'] : ['build', 'prebuilds']).map((dir) => `app/node_modules/${name}/${dir}/`),
  );
  const all = [
    ...entries,
    ...(windows ? [] : [launcher(commit)]),
    ...natives,
    ...application(target, version).filter(
      ({ path }) => !replaced.some((folder) => path.startsWith(folder)),
    ),
  ];
  const archive = windows ? zip(all, seconds) : tarGz(all, seconds);
  verify(archive, target);
  const name = `koda-core-${version}-${target}${windows ? '.zip' : '.tar.gz'}`;
  writeFileSync(join(out, name), archive);
  const pin = { file: name, size: archive.length, sha256: hash(archive), files: all.length };
  writeFileSync(join(out, target + '.json'), JSON.stringify(pin, null, 2) + '\n');
  process.stdout.write(`${name} ${pin.size} ${pin.sha256} ${pin.files} files\n`);
}

function verify(archive: Buffer, target: Target) {
  const found = problems(read(archive, target), target, root);
  if (found.length === 0) return;
  throw new Error(`This is not a bundle for ${target}:\n${found.slice(0, 40).join('\n')}`);
}

const isTarget = (name: string | undefined): name is Target => TARGETS.includes(name ?? '');
const args = process.argv.slice(2);
if (args[0] === '--check') {
  const [, file, target] = args;
  if (!file || !isTarget(target)) throw new Error('--check needs an archive and its target');
  verify(readFileSync(file), target);
} else {
  const targets = args.length > 0 ? args : ['linux-x64'];
  for (const target of targets) {
    if (!isTarget(target)) throw new Error('unknown target ' + target);
    await build(target);
  }
}
