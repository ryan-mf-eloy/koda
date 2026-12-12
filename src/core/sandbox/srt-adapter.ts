import type * as Srt from '@anthropic-ai/sandbox-runtime';
import type { SandboxBackend, SandboxFsConfig } from './ports';

/**
 * The only file that imports `@anthropic-ai/sandbox-runtime` 0.0.83 (breakdown P, `m3-verify`
 * evidence in docs/testing/verify-log.md). Nothing of the library (its types, its `zod@3`
 * schemas, its errors) leaves this file: the port speaks plain strings and lists.
 *
 * Koda runs its own egress proxy (L09 §5.11), so the library is started with that proxy as its
 * **external** HTTP and SOCKS port and an empty allow list: every connection of a sandboxed
 * command leaves through the network namespace's bridge (Linux) or the one loopback port the
 * Seatbelt profile admits (macOS), and Koda's proxy decides it. The library's own proxy never
 * starts, and its ask callback is never registered.
 *
 * The library is loaded on first use, not at Core boot: a Core that never confines a command
 * (Windows, safe mode, an unavailable sandbox) never loads it, and a load failure is a refusal.
 */
type Manager = typeof Srt.SandboxManager;
type SandboxRuntimeConfig = Srt.SandboxRuntimeConfig;
let loading: Promise<Manager> | null = null;
const manager = (): Promise<Manager> => {
  loading ??= import('@anthropic-ai/sandbox-runtime').then((m) => m.SandboxManager);
  return loading;
};

export function createSrtBackend(): SandboxBackend {
  let initializedPort: number | null = null;
  let initializedRg: string | null = null;
  let starting: Promise<void> | null = null;

  const baseConfig = (port: number, ripgrepCommand: string | null): SandboxRuntimeConfig => ({
    network: {
      allowedDomains: [],
      deniedDomains: [],
      httpProxyPort: port,
      socksProxyPort: port,
    },
    filesystem: { denyRead: [], allowRead: [], allowWrite: [], denyWrite: [] },
    // Linux deny-path scan: the library defaults to `rg` on PATH, which users do not have.
    ...(ripgrepCommand ? { ripgrep: { command: ripgrepCommand } } : {}),
  });

  return {
    async initialize(port, ripgrepCommand = null) {
      if (initializedPort === port && initializedRg === ripgrepCommand) return;
      const lib = await manager();
      if (initializedPort !== null) await lib.reset();
      starting ??= lib.initialize(baseConfig(port, ripgrepCommand)).then(() => {
        initializedPort = port;
        initializedRg = ripgrepCommand;
      });
      try {
        await starting;
      } finally {
        starting = null;
      }
    },
    async wrap({ commandLine, config }) {
      if (initializedPort === null) throw new Error('sandbox backend not initialized');
      const custom: Partial<SandboxRuntimeConfig> = { filesystem: toFilesystem(config) };
      // The library resolves relative entries against `process.cwd()`; every entry here is
      // absolute, the child is spawned in its `cwd` and the command line changes into it first.
      return (await manager()).wrapWithSandbox(commandLine, 'bash', custom);
    },
    release() {
      // Only a wrapped command releases, so the library is loaded by then.
      if (initializedPort !== null) void manager().then((lib) => lib.cleanupAfterCommand());
    },
    async reset() {
      if (initializedPort === null) return;
      initializedPort = null;
      initializedRg = null;
      await (await manager()).reset();
    },
  };
}

function toFilesystem(config: SandboxFsConfig): SandboxRuntimeConfig['filesystem'] {
  return {
    denyRead: [...config.denyRead],
    allowRead: [...config.allowRead],
    allowWrite: [...config.allowWrite],
    denyWrite: [...config.denyWrite],
  };
}
