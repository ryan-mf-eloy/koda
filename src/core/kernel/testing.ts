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
