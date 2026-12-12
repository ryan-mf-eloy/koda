import { KodaError } from '../kernel';
import type { SecretRedactor } from './ports';

/**
 * The environment of every child process (L03 §5.5; the only such list, core#16): built from
 * nothing, the base groups below plus one consumer row. Proxy variables lose their userinfo, which
 * is primed into the redactor. Consumed by kernel `process.spawn` from M3 (L01 §5.11).
 */

export const BASE_ENV = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'TERM',
  'COLORTERM',
  'TZ',
  'TMPDIR',
  'TMP',
  'TEMP',
  'NO_COLOR',
  'FORCE_COLOR',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'no_proxy',
] as const;

export const PLATFORM_ENV: Readonly<Record<string, readonly string[]>> = {
  win32: [
    'SystemRoot',
    'SystemDrive',
    'ComSpec',
    'PATHEXT',
    'WINDIR',
    'USERPROFILE',
    'APPDATA',
    'LOCALAPPDATA',
    'ProgramFiles',
    'ProgramFiles(x86)',
    'ProgramData',
    'PROCESSOR_ARCHITECTURE',
    'NUMBER_OF_PROCESSORS',
    'OS',
  ],
  linux: [
    'XDG_RUNTIME_DIR',
    'XDG_CONFIG_HOME',
    'XDG_DATA_HOME',
    'XDG_CACHE_HOME',
    'DISPLAY',
    'WAYLAND_DISPLAY',
  ],
  darwin: ['__CF_USER_TEXT_ENCODING'],
};

/** Names each consumer row of §5.5 may add (the static test of AC 53 checks spawns against it). */
export const CONSUMER_ENV = {
  'agent-shell': [
    'TMPDIR',
    'TMP',
    'TEMP',
    'PWD',
    'TERM',
    'PAGER',
    'GIT_PAGER',
    'GIT_TERMINAL_PROMPT',
    'KODA_AGENT',
    'KODA_RUN',
    'npm_config_cache',
    'PIP_CACHE_DIR',
    'GOMODCACHE',
    'CARGO_HOME',
    'GRADLE_USER_HOME',
    'YARN_CACHE_FOLDER',
    'PNPM_STORE_DIR',
    'MAVEN_OPTS',
  ],
  'user-terminal': ['TERM'],
  'sign-in-terminal': ['TERM', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'COPILOT_HOME'],
  git: [
    'GIT_TERMINAL_PROMPT',
    'GIT_CONFIG_NOSYSTEM',
    'GIT_PAGER',
    'GIT_EDITOR',
    'GIT_ASKPASS',
    'SSH_ASKPASS',
    'GIT_PROXY_COMMAND',
    'GIT_SSH_COMMAND',
    'GIT_AUTHOR_NAME',
    'GIT_AUTHOR_EMAIL',
    'GIT_COMMITTER_NAME',
    'GIT_COMMITTER_EMAIL',
    'SSH_AUTH_SOCK',
    'GNUPGHOME',
    'GPG_TTY',
  ],
  'mcp-stdio': ['TMPDIR', 'TMP', 'TEMP', 'UV_PYTHON_INSTALL_DIR', 'UV_CACHE_DIR'],
  'agent-cli': ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'COPILOT_HOME'],
  'browser-driver': ['PLAYWRIGHT_BROWSERS_PATH'],
} as const satisfies Record<string, readonly string[]>;

export type EnvConsumer = keyof typeof CONSUMER_ENV;

/** Never passed, even when a user or server config names them (§5.5). */
export function isNeverPassed(name: string): boolean {
  if (name === 'KODA_AGENT' || name === 'KODA_RUN') return false;
  return (
    /^KODA_/.test(name) ||
    /^ELECTRON_/.test(name) ||
    /^DYLD_/.test(name) ||
    name === 'NODE_OPTIONS' ||
    name === 'NODE_PATH' ||
    name === 'LD_PRELOAD'
  );
}

/** The secret-name pattern of §5.3, refused for user-declared shell variables (`env.secret_name`). */
export const SECRET_ENV_NAME = /(TOKEN|KEY|SECRET|PASS|PASSWORD|AUTH|CREDENTIAL|COOKIE)/i;

/** True when `name` is in a base group or in some consumer row (the AC 53 static test). */
export function isListedEnvName(name: string): boolean {
  if ((BASE_ENV as readonly string[]).includes(name) || /^LC_[A-Z_]+$/.test(name)) return true;
  if (Object.values(PLATFORM_ENV).some((names) => names.includes(name))) return true;
  return Object.values(CONSUMER_ENV).some((names) => (names as readonly string[]).includes(name));
}

const PROXY_NAMES = new Set(['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy']);

/** A proxy URL without `user:password@`; the removed part is returned for the redactor. */
export function stripProxyUserinfo(value: string): { value: string; userinfo: string | null } {
  const match = /^([a-z][a-z0-9+.-]*:\/\/)([^/@]*)@/i.exec(value);
  if (!match) return { value, userinfo: null };
  const userinfo = match[2] ?? '';
  return { value: (match[1] ?? '') + value.slice(match[0].length), userinfo };
}

export interface ChildEnvOptions {
  consumer: EnvConsumer;
  /** The Core's own environment (`process.env`). */
  source: Readonly<Record<string, string | undefined>>;
  platform: string;
  /** Values of the consumer row (`TMPDIR` = the run temp dir, `KODA_RUN`, …). */
  set?: Readonly<Record<string, string>>;
  /** Plain variables the user declared (agent shell: L10; SSH host vars: L24b). */
  userVars?: Readonly<Record<string, string>>;
  /** Variables an MCP server config declares (values already dereferenced). */
  serverEnv?: Readonly<Record<string, string>>;
  redactor?: SecretRedactor;
}

/** Builds a child environment from nothing (§5.5). */
export function buildChildEnv(options: ChildEnvOptions): Record<string, string> {
  const env: Record<string, string> = {};
  const platformNames = PLATFORM_ENV[options.platform] ?? [];
  for (const [name, value] of Object.entries(options.source)) {
    if (value === undefined) continue;
    const listed =
      (BASE_ENV as readonly string[]).includes(name) ||
      /^LC_[A-Z_]+$/.test(name) ||
      platformNames.includes(name);
    if (!listed) continue;
    if (PROXY_NAMES.has(name)) {
      const stripped = stripProxyUserinfo(value);
      if (stripped.userinfo) {
        const parts = stripped.userinfo.split(':').filter((p) => p.length > 0);
        options.redactor?.prime(`env:proxy:${name}`, [stripped.userinfo, ...parts], 'proxy');
      }
      env[name] = stripped.value;
    } else {
      env[name] = value;
    }
  }
  const allowed = CONSUMER_ENV[options.consumer] as readonly string[];
  for (const [name, value] of Object.entries(options.set ?? {})) {
    if (!allowed.includes(name) || isNeverPassed(name)) {
      throw new KodaError('core.internal', {
        detail: `env ${name} not in the ${options.consumer} row`,
      });
    }
    env[name] = value;
  }
  const fixed = new Set(Object.keys(options.set ?? {}));
  for (const [name, value] of Object.entries(options.userVars ?? {})) {
    if (SECRET_ENV_NAME.test(name)) throw new KodaError('env.secret_name', { params: { name } });
    // What Koda sets for the consumer (`TMPDIR` = the run temp dir, `KODA_RUN`, `PAGER=cat`)
    // is never replaced by a user or model variable (adv-m3 guardrails #3).
    if (!isNeverPassed(name) && !fixed.has(name)) env[name] = value;
  }
  for (const [name, value] of Object.entries(options.serverEnv ?? {})) {
    if (!isNeverPassed(name)) env[name] = value;
  }
  return env;
}

/**
 * The `-c` options every Koda-initiated git call passes before its subcommand (L08 §5.12; adv-m3
 * guardrails #6): a repository's own fsmonitor command and hooks never run, so config a confined
 * command planted is inert for Koda's own git.
 */
export const GIT_HARDENING_ARGS = [
  '-c',
  'core.fsmonitor=false',
  '-c',
  'core.hooksPath=/dev/null',
] as const;

/** The constant part of every Koda-initiated git call (§5.5 git row; L08 §5.12 owns the `-c`s). */
export function gitEnv(sshRemote: boolean): Record<string, string> {
  return {
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_PAGER: 'cat',
    GIT_EDITOR: ':',
    GIT_ASKPASS: '',
    SSH_ASKPASS: '',
    GIT_PROXY_COMMAND: '',
    ...(sshRemote ? { GIT_SSH_COMMAND: 'ssh -o BatchMode=yes' } : {}),
  };
}
