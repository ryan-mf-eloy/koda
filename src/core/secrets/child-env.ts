import { BASE_ENV, PLATFORM_ENV, selectBaseEnvironment } from '@koda/contracts/security/child-env';
import { KodaError } from '../kernel';
import type { SecretRedactor } from './ports';

export { BASE_ENV, PLATFORM_ENV };

const windowsHomeNames: readonly string[] = ['USERPROFILE', 'APPDATA', 'LOCALAPPDATA'];
const runtimeHomeNames = [
  'CLAUDE_CONFIG_DIR',
  'CODEX_HOME',
  'COPILOT_HOME',
  'HOME',
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'XDG_STATE_HOME',
  'XDG_CACHE_HOME',
  ...windowsHomeNames,
] as const;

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
  'sign-in-terminal': ['TERM', ...runtimeHomeNames],
  git: [
    'GIT_TERMINAL_PROMPT',
    'GIT_CONFIG_NOSYSTEM',
    'GIT_CONFIG_GLOBAL',
    'GIT_ALLOW_PROTOCOL',
    'GIT_OPTIONAL_LOCKS',
    'GIT_INDEX_FILE',
    'GIT_LFS_SKIP_SMUDGE',
    'GIT_NO_LAZY_FETCH',
    'GIT_CEILING_DIRECTORIES',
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
  'agent-cli': runtimeHomeNames,
  'copilot-rpc': ['COPILOT_CONNECTION_TOKEN'],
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
  if ((BASE_ENV as readonly string[]).includes(name)) return true;
  if (Object.values(PLATFORM_ENV).some((names) => names.includes(name))) return true;
  return Object.values(CONSUMER_ENV).some((names) => (names as readonly string[]).includes(name));
}

const PROXY_NAMES = new Set(['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy']);

/** A proxy URL without `user:password@`; the removed part is returned for the redactor. */
export function stripProxyUserinfo(value: string): { value: string; userinfo: string | null } {
  const endpoint = value.trim();
  // A literal @ inside the password is accepted by URL parsers. Only the last one
  // delimits the host. Proxy tools also accept authorities without a scheme.
  const at = endpoint.lastIndexOf('@');
  if (at < 0) return { value: endpoint, userinfo: null };
  const scheme = /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.exec(endpoint)?.[0] ?? '';
  return { value: scheme + endpoint.slice(at + 1), userinfo: endpoint.slice(scheme.length, at) };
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

export function inheritedEnvironment({
  source,
  platform,
  redactor,
}: Pick<ChildEnvOptions, 'source' | 'platform' | 'redactor'>) {
  const env = selectBaseEnvironment(source, platform);
  for (const name of PROXY_NAMES) {
    const proxy = env[name];
    if (proxy === undefined) continue;
    const stripped = stripProxyUserinfo(proxy);
    if (stripped.userinfo) {
      const parts = stripped.userinfo.split(':').filter((part) => part.length > 0);
      redactor?.prime(`env:proxy:${name}`, [stripped.userinfo, ...parts], 'proxy');
    }
    env[name] = stripped.value;
  }
  return env;
}

/** Builds a child environment from nothing (§5.5). */
export function buildChildEnv(options: ChildEnvOptions): Record<string, string> {
  const env = inheritedEnvironment(options);
  const allowed = CONSUMER_ENV[options.consumer] as readonly string[];
  for (const [name, value] of Object.entries(options.set ?? {})) {
    if (
      !allowed.includes(name) ||
      isNeverPassed(name) ||
      (options.platform !== 'win32' && windowsHomeNames.includes(name))
    ) {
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
