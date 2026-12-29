import type { Pool } from './quota';

/**
 * "Sync now" for repositories (L22 §5.6, R4413): reads the lists of each repository that has a job
 * again. A resource that is being read is not read twice, and a rate limit still holds.
 */
export function runNow(pool: Pool, refresh: (repoId: string) => void) {
  const { db, resolve } = pool.deps;
  return (ids?: readonly string[]): { started: number } => {
    const jobs = db.conn
      .prepare(
        `select target_id from sync_jobs where kind = 'forge' and target_id is not null
            and (@ids is null or id in (select value from json_each(@ids)))`,
      )
      .pluck()
      .all({ ids: ids ? JSON.stringify(ids) : null }) as string[];
    const ready = jobs.filter((repoId) => {
      try {
        const target = resolve(repoId);
        return target !== undefined && !target.expired && !pool.until(target);
      } catch {
        // One project that lost its trust or its account does not stop the others.
        return false;
      }
    });
    for (const repoId of ready) refresh(repoId);
    return { started: ready.length };
  };
}
