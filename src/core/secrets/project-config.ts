import { createHash, type Hash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, readlink } from 'node:fs/promises';
import type { PathApi } from './folder-paths';

/**
 * The project config a trust dialog shows (L03 §5.13) and `config_hash`, the sha256 of what it
 * holds. Read within limits and without following links (review M1 #14): a link is listed and its
 * target text hashed, never read; a file or folder past the limits makes the hash unique to this
 * trust (`nonce`), so it never matches again and the next check re-prompts ("changed").
 */

export const PROJECT_CONFIG_ENTRIES = [
  'AGENTS.md',
  'CLAUDE.md',
  '.mcp.json',
  '.agents/skills/',
  '.claude/skills/',
  '.koda/',
] as const;

export const CONFIG_LIMITS = {
  perFileBytes: 1024 * 1024,
  totalBytes: 16 * 1024 * 1024,
  files: 2_000,
} as const;

const NO_FOLLOW = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);

interface Budget {
  bytes: number;
  files: number;
  over: boolean;
}

/** Hashes a regular file's bytes, at most up to the limits; past them marks the budget over. */
async function hashFile(hash: Hash, path: string, budget: Budget): Promise<void> {
  budget.files += 1;
  const limit = Math.min(CONFIG_LIMITS.perFileBytes, CONFIG_LIMITS.totalBytes - budget.bytes);
  if (budget.files > CONFIG_LIMITS.files || limit <= 0) {
    budget.over = true;
    return;
  }
  const handle = await open(path, NO_FOLLOW);
  try {
    const chunk = Buffer.alloc(64 * 1024);
    let read = 0;
    for (;;) {
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
      if (bytesRead === 0) break;
      read += bytesRead;
      if (read > limit) {
        budget.over = true;
        break;
      }
      hash.update(chunk.subarray(0, bytesRead));
    }
    budget.bytes += Math.min(read, limit);
  } finally {
    await handle.close();
  }
}

async function hashLink(hash: Hash, path: string): Promise<void> {
  hash.update(`link\0${await readlink(path)}\0`);
}

/** Relative names under `dir`, sorted, links not followed (listed as links). */
async function listTree(dir: string, api: PathApi, budget: Budget): Promise<string[]> {
  const out: string[] = [];
  const walk = async (current: string, prefix: string): Promise<void> => {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      if (out.length >= CONFIG_LIMITS.files) {
        budget.over = true;
        return;
      }
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(api.join(current, entry.name), rel);
      else if (entry.isFile() || entry.isSymbolicLink()) out.push(rel);
    }
  };
  await walk(dir, '');
  return out.sort();
}

export async function projectConfig(
  folder: string,
  api: PathApi,
  nonce: string,
): Promise<{ configFiles: string[]; configHash: string | null }> {
  const hash = createHash('sha256');
  const found: string[] = [];
  const budget: Budget = { bytes: 0, files: 0, over: false };
  for (const entry of PROJECT_CONFIG_ENTRIES) {
    const full = api.join(folder, entry);
    const stat = await lstat(full).catch(() => undefined);
    if (!stat) continue;
    const wantDir = entry.endsWith('/');
    if (!stat.isSymbolicLink() && (wantDir ? !stat.isDirectory() : !stat.isFile())) continue;
    found.push(entry);
    hash.update(`${entry}\0`);
    if (stat.isSymbolicLink()) {
      await hashLink(hash, full);
    } else if (stat.isFile()) {
      await hashFile(hash, full, budget);
    } else {
      for (const file of await listTree(full, api, budget)) {
        const path = api.join(full, file);
        hash.update(`${file}\0`);
        if ((await lstat(path)).isSymbolicLink()) await hashLink(hash, path);
        else await hashFile(hash, path, budget);
      }
    }
    hash.update('\0');
  }
  if (budget.over) hash.update(`over-limit\0${nonce}`);
  return { configFiles: found, configHash: found.length > 0 ? hash.digest('hex') : null };
}
