import {
  accessSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs';
import { delimiter, isAbsolute, join, relative, sep } from 'node:path';
import { CredentialIdSchema } from '@koda/contracts/entities/provider';
import { KodaError } from '../../kernel';
import { buildChildEnv } from '../../secrets';
import type { ExternalKind } from '../ports';
import { probe, quota } from './probe';
import { ProbeProcesses } from './process';
import type { InstallDeps, Machine } from './ports';

function inside(root: string, path: string) {
  const sub = relative(realpathSync(root), path);
  return !isAbsolute(sub) && sub !== '..' && !sub.startsWith('..' + sep);
}
export function localMachine(d: InstallDeps) {
  const data = realpathSync(d.dataDir);
  const processes = new ProbeProcesses(d.clock, d.spawner, d.uuid);
  const env = buildChildEnv({ platform: d.platform, source: d.env, consumer: 'agent-cli' });
  const home = env.HOME ?? env.USERPROFILE;
  const dirs =
    d.discovery === 'path'
      ? (env.PATH ?? '').split(delimiter).filter(isAbsolute)
      : [
          ...(env.PATH ?? '').split(delimiter),
          ...(home
            ? ['.local/bin', '.claude/local', '.npm-global/bin', '.bun/bin'].map((p) =>
                join(home, p),
              )
            : []),
          ...(d.platform === 'win32'
            ? [join(env.APPDATA ?? '', 'npm'), join(env.LOCALAPPDATA ?? '', 'Programs')]
            : ['/opt/homebrew/bin', '/usr/local/bin']),
        ].filter((p) => isAbsolute(p));
  const fail = () => new KodaError('runtime.not_executable');
  function executable(command: string) {
    if (d.discovery === 'disabled') throw new KodaError('runtime.not_installed');
    if (!isAbsolute(command) && !/^[-\w.]+$/.test(command)) throw fail();
    const paths = isAbsolute(command)
      ? [command]
      : dirs.map((dir) =>
          join(
            dir,
            command +
              (d.platform === 'win32' && !command.toLowerCase().endsWith('.exe') ? '.exe' : ''),
          ),
        );
    for (const path of paths) {
      if (!existsSync(path)) continue;
      try {
        const real = realpathSync(path),
          workspace = d.workspaceFolder();
        if (inside(data, real) || (workspace && existsSync(workspace) && inside(workspace, real)))
          throw fail();
        const stat = statSync(real, { bigint: true });
        if (!stat.isFile() || (d.platform === 'win32' && !/\.exe$/i.test(real))) throw fail();
        accessSync(real, constants.X_OK);
        return {
          path: real,
          stamp: [stat.dev, stat.ino, stat.size, stat.ctimeNs, stat.mtimeNs].join(':'),
        };
      } catch {
        throw fail();
      }
    }
    throw new KodaError('runtime.not_installed');
  }
  let discovered: Promise<void> | undefined;
  async function readPath() {
    if (!home || !isAbsolute(home)) return;
    const windows = d.platform === 'win32';
    const tool = windows ? join(env.SystemRoot ?? '', 'System32', 'reg.exe') : d.shell;
    if (!isAbsolute(tool)) return;
    const command = executable(tool).path;
    const args = windows
      ? ['query', 'HKCU\\Environment', '/v', 'Path']
      : ['-ilc', `printf '\\nKODA_PATH=%s\\n' "$PATH"`];
    const { code, stdout } = await processes.run({
      argv: [command, ...args],
      cwd: home,
      env,
      timeoutMs: 3000,
    });
    if (code !== 0) return;
    const value = windows
      ? /^[ \t]*Path[ \t]+REG_(?:EXPAND_)?SZ[ \t]+([^\r\n]+)/im.exec(stdout)?.[1]
      : /^KODA_PATH=([^\r\n]+)\r?\n?$/.exec(stdout.slice(stdout.lastIndexOf('KODA_PATH=')))?.[1];
    if (!value) return;
    const candidates = value
      .split(delimiter)
      .filter(
        (p) =>
          isAbsolute(p) &&
          !p.includes('\0') &&
          !d.redactor.containsSecret(p) &&
          !p.startsWith('\\\\'),
      );
    dirs.unshift(...new Set(candidates));
  }
  function privateDir(parts: string[], create: boolean) {
    let path = data;
    for (const [index, part] of parts.entries()) {
      path = join(path, part);
      if (create && (index === parts.length - 1 || !existsSync(path)))
        mkdirSync(path, { mode: 0o700 });
      const stat = lstatSync(path);
      if (
        !stat.isDirectory() ||
        stat.isSymbolicLink() ||
        realpathSync(path) !== path ||
        (d.platform !== 'win32' && (stat.mode & 0o077) !== 0)
      )
        throw fail();
    }
    return path;
  }
  function directory(id: string, runtime: ExternalKind, create: boolean) {
    return privateDir(['runtimes', runtime, CredentialIdSchema.parse(id)], create);
  }
  return {
    discoverPath() {
      if (d.discovery && d.discovery !== 'system') return Promise.resolve();
      return (discovered ??= readPath().catch(() => {}));
    },
    platform: d.platform,
    shell: d.shell,
    env,
    executable,
    directory,
    remove(id: string, runtime: ExternalKind) {
      rmSync(directory(id, runtime, false), { recursive: true });
    },
    scratch(id: string) {
      const dir = privateDir(['runtime-probes', id], true);
      return {
        dir,
        close() {
          rmSync(dir, { recursive: true, force: true });
        },
      };
    },
    quota: (cmd) => quota(processes, cmd),
    run: (cmd) => processes.run(cmd),
    probe: (runtime, cmd) => probe(processes, runtime, cmd),
    close: () => processes.close(),
  } satisfies Machine & { close(): void; discoverPath(): Promise<void> };
}
export function isolatedEnv(
  machine: Pick<Machine, 'platform' | 'env'>,
  runtime: ExternalKind,
  dir: string | null,
): Record<string, string> {
  return {
    ...buildChildEnv({ platform: machine.platform, source: machine.env, consumer: 'agent-cli' }),
    ...overrides(machine.platform, runtime, dir),
  };
}
export function overrides(platform: string, runtime: ExternalKind, dir: string | null) {
  const env: Record<string, string> = {};
  if (!dir) return env;
  if (runtime === 'claude-cli') return { ...env, CLAUDE_CONFIG_DIR: dir };
  if (runtime === 'codex') return { ...env, CODEX_HOME: dir };
  if (runtime === 'copilot') env.COPILOT_HOME = dir;
  return {
    ...env,
    HOME: dir,
    XDG_CONFIG_HOME: dir,
    XDG_DATA_HOME: dir,
    XDG_CACHE_HOME: dir,
    XDG_STATE_HOME: dir,
    ...(platform === 'win32' ? { USERPROFILE: dir, APPDATA: dir, LOCALAPPDATA: dir } : {}),
  };
}
