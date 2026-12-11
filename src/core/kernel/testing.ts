import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeClock } from './clock';
import { createEventBus, type KernelEvents } from './event-bus';
import { createTestIdGenerator } from './ids';
import { createLogger, memorySink } from './logger';

/** Test helpers shared by Core module tests. Not exported from `index.ts`. */
export function tempDir(prefix = 'koda-test-'): { path: string; cleanup(): void } {
  const path = mkdtempSync(join(tmpdir(), prefix));
  return { path, cleanup: () => rmSync(path, { recursive: true, force: true }) };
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
