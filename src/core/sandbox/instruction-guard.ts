import { createHash } from 'node:crypto';
import type { BigIntStats, Stats } from 'node:fs';
import { dirname } from 'node:path';
import { lstat, realpath } from 'node:fs/promises';
import { fingerprintOf } from '../workspace';
import { gitInventory } from './git-inventory';
import { INSTRUCTION_PATHS } from './profile';
import { under, withVerified } from './scan';

const rules = [...INSTRUCTION_PATHS, 'SKILL.md', 'skills'].map(
  (name) => '/' + name.toLowerCase() + '/',
);

export function isInstruction(path: string, roots: readonly string[]) {
  return roots.some((root) => {
    if (!under(path, [root])) return false;
    const normalized = path.slice(root.length).toLowerCase() + '/';
    return rules.some((rule) => normalized.includes(rule));
  });
}

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

export function pathKey(path: string, platform: NodeJS.Platform) {
  return digest(platform === 'darwin' ? path.normalize('NFC').toLowerCase() : path);
}

export function fileIdentity(stat: BigIntStats | Stats) {
  // Node's regular Stats and BigIntStats expose different time precision.
  return digest(
    [Number(stat.dev), Number(stat.ino), Math.trunc(Number(stat.birthtimeMs))].join(':'),
  );
}

export interface Instruction {
  key: string;
  identity: string;
  fingerprint: string;
}

function stamp(stat: BigIntStats) {
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
}

async function instruction(
  key: string,
  path: string,
  roots: readonly string[],
  linkedDirectories: Set<string>,
): Promise<Instruction> {
  const actual = await realpath(path).catch(() => null);
  const target = actual && under(actual, roots) ? await lstat(actual) : null;
  if (actual && target?.isDirectory()) linkedDirectories.add(actual);
  if (actual && target?.isFile()) {
    return withVerified(actual, false, async (fh) => ({
      key,
      identity: fileIdentity(await fh.stat()),
      fingerprint: await fingerprintOf(fh),
    }));
  }
  // Never open a device, a dangling link or an external target to fingerprint an instruction.
  return { key, identity: fileIdentity(await lstat(path)), fingerprint: '' };
}

/** Share the complete Git walk with file provenance. Only instruction contents need hashing. */
export async function inventory(
  roots: readonly string[],
  mode: 'before' | 'after',
  platform: NodeJS.Platform,
  cache?: string | null,
) {
  const stamps = new Map<string, string>();
  const names = new Map<string, string>();
  const instructions = new Map<string, Instruction>();
  const linkedDirectories = new Set<string>();
  const git = await gitInventory(roots, mode, async (path, entry, stat) => {
    if (entry.isDirectory()) return;
    const key = pathKey(path, platform);
    if (stat?.isFile() && !(cache && under(path, [cache]))) {
      stamps.set(key, stamp(stat));
      names.set(key, path);
    }
    if (isInstruction(path, roots)) {
      instructions.set(key, await instruction(key, path, roots, linkedDirectories));
    }
  });
  // Directory links must not trigger a second traversal. Match the real children already
  // discovered by the no-follow walk, never anything outside these roots.
  if (linkedDirectories.size) {
    for (const [key, path] of names) {
      if (instructions.has(key)) continue;
      for (let dir = dirname(path); dir !== dirname(dir); dir = dirname(dir)) {
        if (!linkedDirectories.has(dir)) continue;
        instructions.set(key, await instruction(key, path, roots, linkedDirectories));
        break;
      }
    }
  }
  return { git, stamps, names, instructions };
}
