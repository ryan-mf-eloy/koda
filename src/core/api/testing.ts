import { Buffer } from 'node:buffer';
import type { BridgeParams, BridgeResult, CoreToMainMethod } from '@koda/contracts/host-bridge';
import { KodaError, type CoreConfig } from '../kernel';
import { tempDir, testKernel } from '../kernel/testing';
import { abandonCore, openCore, type Core, type CoreOverrides, type CorePorts } from './compose';
import type { GitConfig, HostBridge, KeyWrapper, OsUser, OsUserInfo } from './ports';

/** Test-only helpers (reached only from `*.test.ts`, eslint boundaries). */

/** Module tests drive a test Core through the real interceptor (boundaries allow only this file). */
export { createInProcessClient } from './client';

export interface TestCoreOptions extends CoreOverrides {
  /** Replaces individual host ports (`hostBridge`, `keyWrapper`, `gitConfig`, `osUser`, …). */
  ports?: Partial<CorePorts>;
  /** Start of the fake clock (UTC ms); a reopened data dir usually needs a later one. */
  clockStart?: number;
}

/**
 * Opens a real Core on a temp data dir with the fake kernel and `fakeOsUser`. `options.facades`
 * replace the stub routes of modules that have not landed; `options.guards` the M1 RPC guards.
 */
export function openTestCore(
  overrides: Partial<CoreConfig> = {},
  dataDir?: string,
  options: TestCoreOptions = {},
) {
  const dir = dataDir ? undefined : tempDir();
  const kernel = testKernel(options.clockStart);
  const config: CoreConfig = {
    flavour: 'headless',
    dataDir: dataDir ?? dir?.path ?? '',
    coreEpoch: 1,
    appVersion: '9.9.9-test',
    safeMode: false,
    logLevel: 'debug',
    ...overrides,
  };
  const ports: CorePorts = {
    ...kernel,
    runtime: { platform: 'linux', node: '22.0.0' },
    freeDiskBytes: () => undefined,
    osUser: fakeOsUser(),
    ...options.ports,
  };
  const core: Core = openCore(config, ports, options);
  return {
    ...kernel,
    core,
    dataDir: config.dataDir,
    close() {
      core.close();
      dir?.cleanup();
    },
    /** Dies like a killed process: no clean-shutdown mark, lock released, temp dir kept. */
    crash() {
      abandonCore(core);
    },
  };
}

type BridgeHandlers = {
  [M in CoreToMainMethod]?: (params: BridgeParams<M>) => BridgeResult<M> | Promise<BridgeResult<M>>;
};

export interface FakeHostBridge extends HostBridge {
  /** Every call, in order. */
  readonly calls: { method: CoreToMainMethod; params: unknown }[];
}

/** A HostBridge answering from `handlers`; a method without one fails `core.no_host`. */
export function fakeHostBridge(handlers: BridgeHandlers = {}): FakeHostBridge {
  const calls: FakeHostBridge['calls'] = [];
  return {
    calls,
    async call<M extends CoreToMainMethod>(method: M, params: BridgeParams<M>) {
      calls.push({ method, params });
      const handler = handlers[method] as
        ((params: BridgeParams<M>) => BridgeResult<M> | Promise<BridgeResult<M>>) | undefined;
      if (!handler) throw new KodaError('core.no_host', { detail: method });
      return handler(params);
    },
  };
}

const WRAP_PREFIX = 'koda-test-wrap:';

/**
 * A deterministic, reversible key wrapper (no OS keyring in CI). Not secret: the wrap is the key
 * with a marker. `unwrap` of anything else fails `vault.unreadable`, like a foreign keychain.
 */
export function testKeyWrapper(
  backend: { backend: string; asyncAvailable: boolean } = {
    backend: 'test',
    asyncAvailable: true,
  },
): KeyWrapper {
  return {
    backend: () => Promise.resolve(backend),
    wrap: (key) => Promise.resolve(Buffer.from(WRAP_PREFIX + key).toString('base64')),
    unwrap(wrapped) {
      const text = Buffer.from(wrapped, 'base64').toString();
      if (!text.startsWith(WRAP_PREFIX)) {
        return Promise.reject(new KodaError('vault.unreadable'));
      }
      return Promise.resolve(text.slice(WRAP_PREFIX.length));
    },
  };
}

/** `git config --global` with the given values (both unset by default). */
export function fakeGitConfig(
  user: { name?: string | null; email?: string | null } = {},
): GitConfig {
  return {
    globalUser: () => Promise.resolve({ name: user.name ?? null, email: user.email ?? null }),
  };
}

/** The OS account `ada` (full name unknown) with home `/home/ada`, or the given values. */
export function fakeOsUser(info: Partial<OsUserInfo> = {}): OsUser {
  const value: OsUserInfo = { username: 'ada', fullName: null, homeDir: '/home/ada', ...info };
  return { info: () => Promise.resolve(value) };
}
