import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as z from 'zod';
import type { Clock } from '../kernel';

/** L03 §5.11: `image-proxy` results are cached in `cache/img` 24 h, keyed by the URL's hash. */
export const IMAGE_CACHE_MS = 24 * 60 * 60_000;

const Meta = z.object({ contentType: z.string().min(1).max(64), at: z.number() });

export function imageKey(url: string): string {
  return createHash('sha256').update(url).digest('hex');
}

export function createImageCache(deps: { dir: string; clock: Clock }) {
  return {
    get(url: string): { contentType: string; data: Uint8Array } | null {
      const base = join(deps.dir, imageKey(url));
      try {
        const meta = Meta.safeParse(JSON.parse(readFileSync(`${base}.json`, 'utf8')));
        if (!meta.success || deps.clock.now() - meta.data.at >= IMAGE_CACHE_MS) return null;
        if (!statSync(base).isFile()) return null;
        return { contentType: meta.data.contentType, data: readFileSync(base) };
      } catch {
        return null;
      }
    },
    put(url: string, contentType: string, data: Uint8Array): void {
      mkdirSync(deps.dir, { recursive: true, mode: 0o700 });
      const base = join(deps.dir, imageKey(url));
      writeFileSync(`${base}.tmp`, data, { mode: 0o600 });
      renameSync(`${base}.tmp`, base);
      writeFileSync(`${base}.json`, JSON.stringify({ contentType, at: deps.clock.now() }), {
        mode: 0o600,
      });
    },
  };
}
