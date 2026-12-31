import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { createInProcessClient, openTestCore } from '../../src/core/api/testing';
import { buildDatabase } from './build';
import { copyKept, keptDir, removeFolder, seedTime } from './kept';
import type { SeedSpec } from './spec';

export { idOf, LARGE, LONG_CONVERSATION, SMALL, type SeedSpec } from './spec';
export { seedTime } from './kept';

/**
 * The data folder of a workload, kept for the rest of the day. The first Core that opens it builds
 * the search index and finishes the onboarding: a measurement never pays for either.
 */
export async function seedDir(spec: SeedSpec, now = Date.now()): Promise<string> {
  const end = seedTime(now);
  const dir = keptDir(spec, now);
  if (existsSync(dir)) return dir;
  const work = `${dir}.building-${String(process.pid)}`;
  if (existsSync(work)) removeFolder(work);
  mkdirSync(work, { recursive: true });
  buildDatabase(work, spec, end);
  const t = openTestCore({}, work, { clockStart: end });
  try {
    const client = createInProcessClient(t.core, 'local-desktop');
    await client.onboarding.complete({
      skipped: true,
      idempotencyKey: '01JM0CK00000000000000PERF1',
    });
    t.core.db.conn.pragma('wal_checkpoint(truncate)');
  } finally {
    t.close();
  }
  renameSync(work, dir);
  return dir;
}

/** A copy that a measurement may write to. */
export async function seededCopy(spec: SeedSpec, now?: number) {
  await seedDir(spec, now);
  return copyKept(spec, now);
}
