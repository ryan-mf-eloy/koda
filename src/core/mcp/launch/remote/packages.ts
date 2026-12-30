import { posix } from 'node:path';
import * as z from 'zod';
import { KodaError, type IdGenerator } from '../../../kernel';
import type { ConnectionTransport } from '../../../provider-net';
import { sha256Hex } from '../../../workspace';
import { runtimeVersion, type Kind } from '../commands';
import {
  binaryName,
  constrainWheel,
  failed,
  pinPackage,
  verifyLock,
  type Package,
  type Replay,
} from '../package-pin';
import { npmArguments, wheelArguments } from '../packages';
import type { Preview } from '../prepare';
import type { McpHostMachine } from './ports';

/** npm and PyPI servers on a host, with the pins and the checks of this computer (L24b §5.34). */

export interface HostPackageDeps {
  ids: Pick<IdGenerator, 'ulid'>;
  transport: ConnectionTransport;
  catalogueIntegrity?: string | undefined;
}

const INSTALL_MS = 120_000;
const MAX_LOCK = 16 * 1024 * 1024;

/** A name on the `PATH` or a full path, and the kind: its npm too, and what each says it is. */
const FIND = `real() { readlink -f -- "$1" 2> /dev/null || printf '%s\\n' "$1"; }
p=$(command -v -- "$1" 2> /dev/null) || exit 0
case $p in /*) ;; *) exit 0 ;; esac
p=$(real "$p")
printf '%s\\n' "$p" "$("$p" --version 2> /dev/null < /dev/null | head -n 1)"
[ "$2" = node ] || exit 0
n=\${p%/*}/../lib/node_modules/npm/bin/npm-cli.js
[ -f "$n" ] || n=$(command -v npm 2> /dev/null) || exit 0
n=$(real "$n")
printf '%s\\n' "$n" "$("$p" "$n" --version 2> /dev/null < /dev/null | head -n 1)"
`;
/** What is left of older installations of this server goes away with the first new one. */
const MAKE = `umask 077
mkdir -p -- "\${1%/*}" && [ ! -h "\${1%/*}" ] && [ -O "\${1%/*}" ] || exit 1
[ -z "$2" ] || for old in "$3"/*/"$2"-* "$3"/*/*/"$2"-*; do [ ! -d "$old" ] || rm -rf -- "$old"; done
mkdir -- "$1"
`;
/** An installer sees nothing of the user but the way to the network. */
const RUN = `umask 077
cd -- "$1" || exit 1
home=$1 python=$2 cache=$3
shift 3
exec /usr/bin/env -i HOME="$home" TMPDIR="$home" PATH="\${1%/*}:/usr/local/bin:/usr/bin:/bin" \\
  UV_PYTHON_INSTALL_DIR="$python" UV_CACHE_DIR="$cache" \\
  \${HTTPS_PROXY:+HTTPS_PROXY="$HTTPS_PROXY"} \${https_proxy:+https_proxy="$https_proxy"} \\
  \${NO_PROXY:+NO_PROXY="$NO_PROXY"} \${no_proxy:+no_proxy="$no_proxy"} \\
  "$@" > /dev/null 2>&1
`;
/** Every file, mode and link of an installation in one number, as on this computer. */
const LOOK = `cd -- "$1" || exit 1
if command -v sha256sum > /dev/null 2>&1; then sum() { sha256sum "$@"; }; run=sha256sum
else sum() { shasum -a 256 "$@"; }; run='shasum -a 256'; fi
export LC_ALL=C
{
  find . -type f -exec $run {} + | sort
  find . ! -type d -exec ls -ld {} + | sort
  find . -type d | sort
} | sum
`;
const REMOVE = `rm -rf -- "$1"
`;

/**
 * The interpreter of the host when it is new enough, else the one that Koda keeps there after a yes
 * (L24b §5.34).
 */
export async function hostRuntime(m: McpHostMachine, kind: Kind, signal: AbortSignal) {
  async function look(where: string) {
    const said = await m.script(FIND, [where, kind], { signal, timeoutMs: 15_000 });
    const [command = '', itself = '', npm = '', npmSaid = ''] = said.split('\n');
    const version = runtimeVersion(itself);
    const [major = 0, minor = 0] = (version ?? '').split('.').map(Number);
    const fits =
      kind === 'node' ? major >= 20 && parseInt(npmSaid, 10) >= 9 : major > 0 || minor >= 4;
    return posix.isAbsolute(command) && version && fits ? { command, npm } : undefined;
  }
  const own = await look(kind);
  if (own) return own;
  const managed = await m.managed(kind, signal);
  const found = managed && (await look(managed));
  if (found) return found;
  throw new KodaError('mcp.runtime_missing', { params: { tool: kind } });
}

const manifest = z.object({ bin: z.union([z.string(), z.record(z.string(), z.string())]) });
async function binOf(m: McpHostMachine, pkg: Package, path: string): Promise<string> {
  const bin = binaryName(pkg);
  let root = path;
  let at = posix.join(path, '.venv/bin', bin);
  if (pkg.kind === 'npm') {
    root = posix.join(path, 'node_modules', pkg.name);
    const text = await m.read(posix.join(root, 'package.json'), 1024 * 1024);
    const { bin: named } = manifest.parse(JSON.parse(text.toString('utf8')));
    at = posix.join(root, typeof named === 'string' ? named : (named[bin] ?? failed()));
  }
  const entry = await m.realpath(at);
  if (!entry?.startsWith(root + '/') || !(await m.isFile(entry))) failed();
  return entry;
}

export function hostPackages(d: HostPackageDeps) {
  /** Servers whose old folders were looked for since this Core began. */
  const swept = new Set<string>();

  async function put(
    m: McpHostMachine,
    pkg: Package,
    path: string,
    runtime: Awaited<ReturnType<typeof hostRuntime>>,
    signal: AbortSignal,
    how: { replay?: Replay | undefined; scripts: boolean },
  ): Promise<Buffer<ArrayBuffer>> {
    const below = (name: string) => posix.join(path, name);
    const run = (args: readonly string[]) => {
      const python = posix.join(m.root, 'runtime/python');
      const own = [path, python, posix.join(m.root, 'cache/uv'), runtime.command, ...args];
      return m.script(RUN, own, { signal, timeoutMs: INSTALL_MS });
    };
    const { replay } = how;
    const same = { replay: !!replay, scripts: how.scripts };
    if (pkg.kind === 'npm') {
      const lock = below('package-lock.json');
      const npm = npmArguments(path, posix.join, `${pkg.name}@${pkg.version ?? failed()}`, same);
      await m.write(below('package.json'), Buffer.from(npm.manifest));
      if (replay) await m.write(lock, replay.lock);
      await run([runtime.npm, ...npm.args]);
      return m.read(lock, MAX_LOCK);
    }
    const lock = below('requirements.txt');
    const steps = wheelArguments(same);
    if (replay) await m.write(lock, replay.lock);
    else {
      const wanted = `${pkg.name}==${pkg.version ?? failed()}\n`;
      await m.write(below('requirements.in'), Buffer.from(wanted));
      await run(steps.compile);
    }
    let bytes = await m.read(lock, MAX_LOCK);
    if (d.catalogueIntegrity) {
      bytes = Buffer.from(constrainWheel(pkg, bytes, d.catalogueIntegrity));
      await m.script(REMOVE, [lock], { signal });
      await m.write(lock, bytes);
    }
    verifyLock(pkg, bytes, '');
    await run(steps.venv);
    await run(steps.install);
    return bytes;
  }

  return async function install(
    m: McpHostMachine,
    pkg: Package,
    id: string,
    signal: AbortSignal,
    scripts: boolean,
    replay?: Replay,
  ): Promise<Preview> {
    if (replay && sha256Hex(replay.lock) !== replay.lockHash) failed();
    const runtime = await hostRuntime(m, pkg.kind === 'npm' ? 'node' : 'uv', signal);
    const { launch, integrity } = await pinPackage(pkg, d.transport, signal, replay);
    if (launch.kind === 'npm' && d.catalogueIntegrity && d.catalogueIntegrity !== integrity)
      failed();
    if (replay) verifyLock(launch, replay.lock, integrity);
    const all = posix.join(m.root, 'pkgs', launch.kind);
    const path = posix.join(all, `${launch.name}@${launch.version}`, `${id}-${d.ids.ulid()}`);
    const never = new AbortController().signal;
    // A host that is away keeps the folder until the next installation of the server there.
    const remove = () =>
      m.script(REMOVE, [path], { signal: never }).then(
        () => undefined,
        () => undefined,
      );
    await m.script(MAKE, [path, swept.has(id) ? '' : id, all], { signal });
    swept.add(id);
    try {
      const lock = await put(m, launch, path, runtime, signal, { replay, scripts });
      const lockedDependencies = verifyLock(launch, lock, integrity);
      const lockHash = sha256Hex(lock);
      if (replay && replay.lockHash !== lockHash) failed();
      return {
        ...{ launch, integrity: integrity || lockHash, lockedDependencies, lock, lockHash, path },
        bin: await binOf(m, launch, path),
        there: {
          remove,
          fingerprint: () => m.script(LOOK, [path], { signal: never, timeoutMs: INSTALL_MS }),
        },
      };
    } catch (error) {
      await remove();
      if (error instanceof KodaError) throw error;
      return failed();
    }
  };
}
export type HostPackages = ReturnType<typeof hostPackages>;
