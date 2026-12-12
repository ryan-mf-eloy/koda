import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeClock } from './clock';
import { createEventBus, type KernelEvents } from './event-bus';
import { createTestIdGenerator } from './ids';
import { createLogger, memorySink } from './logger';

/** Test helpers shared by Core module tests. Not exported from `index.ts`. */

/**
 * A new temp directory, as the OS names it on disk: the OS temp dir is often reached through a
 * link (`/var` → `/private/var` on macOS) or an 8.3 short name (`RUNNER~1` on Windows), and the
 * Core stores real paths, so expectations are built from the real path.
 */
export function realTempDir(prefix: string): string {
  return realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
}

/**
 * Removes a test directory. Close every database and file in it first: Windows refuses to delete
 * an open file (`EBUSY`). The retries only absorb a scanner holding a file for a moment.
 */
export function removeDir(path: string): void {
  rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

export function tempDir(prefix = 'koda-test-'): { path: string; cleanup(): void } {
  const path = realTempDir(prefix);
  return { path, cleanup: () => removeDir(path) };
}

export function testKernel(start?: number) {
  const clock = new FakeClock(start);
  const sink = memorySink();
  return {
    clock,
    sink,
    logger: createLogger({ clock, sinks: [sink], level: 'debug' }),
    ids: createTestIdGenerator(clock),
    bus: createEventBus<KernelEvents>(),
  };
}

/**
 * M3 (breakdown §2.6): a sandbox stand-in that records every profile it was asked to apply and
 * never confines (`wrap` returns the command unchanged). Structurally matches `sandbox`'s port.
 */
export function fakeSandbox(status: 'active' | 'unavailable' | 'unsandboxed' = 'active') {
  const profiles: { command: string; args: readonly string[]; profile: unknown }[] = [];
  return {
    profiles,
    status: () => status,
    wrap(command: string, args: readonly string[], profile: unknown) {
      if (status === 'unavailable') return null;
      profiles.push({ command, args, profile });
      return { command, args: [...args] };
    },
  };
}

/**
 * M3: the macOS guardrail-anchor bridge stand-in (`vault.anchorRead/Write/Delete`, L01 §3.6).
 * `supported: false` answers like Windows and Linux (`{ unsupported: true }`); `delayMs` with a
 * clock models a slow Keychain (L03 AC on a 50 ms anchor write).
 */
export function fakeAnchor(
  options: { supported?: boolean; delayMs?: number; clock?: FakeClock } = {},
) {
  const supported = options.supported ?? true;
  let value: string | null = null;
  const writes: string[] = [];
  const wait = () =>
    options.delayMs && options.clock
      ? new Promise<void>((resolve) => options.clock?.setTimer(options.delayMs ?? 0, resolve))
      : Promise.resolve();
  return {
    writes,
    get value() {
      return value;
    },
    async read(): Promise<{ anchor: string | null } | { unsupported: true }> {
      await wait();
      return supported ? { anchor: value } : { unsupported: true };
    },
    async write(anchor: string): Promise<{ ok: true } | { unsupported: true }> {
      await wait();
      if (!supported) return { unsupported: true };
      value = anchor;
      writes.push(anchor);
      return { ok: true };
    },
    async delete(): Promise<{ ok: true } | { unsupported: true }> {
      await wait();
      if (!supported) return { unsupported: true };
      value = null;
      return { ok: true };
    },
  };
}
