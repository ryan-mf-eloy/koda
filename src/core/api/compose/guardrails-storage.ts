import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Kernel } from './types';

/**
 * L09 §5.2 step 8 (`storage.assertQuota`, L10): whether an agent's output folder has reached its
 * `storage_limit_bytes`. The folder is measured by `lstat` (links are not followed), stopping as
 * soon as the limit is passed, and the answer is kept for a minute per agent so a decision costs
 * no walk most of the time. A folder that cannot be read counts what it could read.
 */

const TTL_MS = 60_000;

/** True when the regular files under `dir` add up to more than `limit` bytes. */
export function usageOver(dir: string, limit: number): boolean {
  let used = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop() ?? '';
    let names: string[];
    try {
      names = readdirSync(current);
    } catch {
      continue;
    }
    for (const name of names) {
      const child = join(current, name);
      try {
        const stat = lstatSync(child);
        if (stat.isDirectory()) stack.push(child);
        else used += stat.size;
      } catch {
        // vanished: skip
      }
      if (used > limit) return true;
    }
  }
  return false;
}

export function storageQuotaOf(k: Kernel): (agentId: string, outputDir: string) => boolean {
  const limitOf = k.db.conn.prepare('select storage_limit_bytes from agents where id = ?').pluck();
  const cache = new Map<string, { at: number; full: boolean }>();
  return (agentId, outputDir) => {
    const now = k.clock.now();
    const hit = cache.get(agentId);
    if (hit && now - hit.at < TTL_MS && now >= hit.at) return hit.full;
    const limit = limitOf.get(agentId) as number | null | undefined;
    const full = typeof limit === 'number' && usageOver(outputDir, limit);
    cache.set(agentId, { at: now, full });
    return full;
  };
}
