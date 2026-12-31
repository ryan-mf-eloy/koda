import { constants, cpSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInProcessClient, openTestCore } from '../../src/core/api/testing';
import { removeDir, tempDir } from '../../src/core/kernel/testing';
import { buildDatabase, DAY } from './build';
import type { SeedSpec } from './spec';

export { idOf, LARGE, LONG_CONVERSATION, SMALL, type SeedSpec } from './spec';

/** Change it with the content of a seed, so that a kept one is built again. */
const VERSION = 1;
const CACHE = resolve(import.meta.dirname, '../../node_modules/.cache/koda-perf');

/** A seed ends at the start of a day (UTC), so a window with the real clock finds fresh rows. */
export const seedTime = (now: number): number => Math.floor(now / DAY) * DAY;

/**
 * The data folder of a workload, kept for the rest of the day. The first Core that opens it builds
 * the search index and finishes the onboarding: a measurement never pays for either.
 */
export async function seedDir(spec: SeedSpec, now = Date.now()): Promise<string> {
  const end = seedTime(now);
  const day = new Date(end).toISOString().slice(0, 10);
  const dir = resolve(CACHE, `${spec.name}-v${String(VERSION)}-${day}`);
  if (existsSync(dir)) return dir;
  const work = `${dir}.building-${String(process.pid)}`;
  if (existsSync(work)) removeDir(work);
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
  const source = await seedDir(spec, now);
  const target = tempDir('koda-perf-');
  cpSync(source, target.path, { recursive: true, mode: constants.COPYFILE_FICLONE });
  return { dir: target.path, cleanup: target.cleanup };
}
