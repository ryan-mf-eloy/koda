import { SandboxManager, type SandboxRuntimeConfig } from '@anthropic-ai/sandbox-runtime';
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
 */
export function createSrtBackend(options: { ripgrepCommand?: string } = {}): SandboxBackend {
  let initializedPort: number | null = null;
  let starting: Promise<void> | null = null;

  const baseConfig = (port: number): SandboxRuntimeConfig => ({
    network: {
      allowedDomains: [],
      deniedDomains: [],
      httpProxyPort: port,
      socksProxyPort: port,
    },
    filesystem: { denyRead: [], allowRead: [], allowWrite: [], denyWrite: [] },
    ...(options.ripgrepCommand ? { ripgrep: { command: options.ripgrepCommand } } : {}),
  });

  return {
    async initialize(port) {
      if (initializedPort === port) return;
      if (initializedPort !== null) await SandboxManager.reset();
      starting ??= SandboxManager.initialize(baseConfig(port)).then(() => {
        initializedPort = port;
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
      return SandboxManager.wrapWithSandbox(commandLine, 'bash', custom);
    },
    release() {
      SandboxManager.cleanupAfterCommand();
    },
    async reset() {
      initializedPort = null;
      await SandboxManager.reset();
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
