import { lstatSync, readdirSync, rmSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { INSTRUCTION_PATHS } from './profile';

/**
 * Instruction files and CI config below the top level of a write root (`packages/x/CLAUDE.md`,
 * `sub/.claude/…`; adv-m3 guardrails #10). The profile denies writes to the ones that exist
 * (bubblewrap binds literal paths only); on Linux, where the library cannot refuse the creation
 * of a path it does not know, a confined command's new ones are removed when it ends, unless the
 * call carried an approved `persistent_instructions` reason. macOS refuses their creation by
 * pattern (Seatbelt).
 */

/** Entries listed per scan; past it the rest of the tree is not looked at. */
const SCAN_CAP = 10_000;
const SKIP = new Set(['.git', 'node_modules']);

const matchesInstruction = (rel: string): boolean => {
  const parts = rel.split(sep).map((p) => p.toLowerCase());
  return INSTRUCTION_PATHS.some((path) => {
    const want = path.toLowerCase().split('/');
    const tail = parts.slice(-want.length);
    return parts.length > want.length && want.every((w, i) => w === tail[i]);
  });
};

/** Existing instruction paths below `root` (not at its top level), by `lstat`, capped. */
export function nestedInstructionPaths(root: string): string[] {
  const out: string[] = [];
  const stack = [root];
  let seen = 0;
  while (stack.length > 0) {
    const dir = stack.pop() ?? '';
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (++seen > SCAN_CAP) return out;
      const path = join(dir, name);
      if (matchesInstruction(relative(root, path))) {
        out.push(path);
        continue;
      }
      try {
        if (!SKIP.has(name) && lstatSync(path).isDirectory()) stack.push(path);
      } catch {
        // vanished
      }
    }
  }
  return out;
}

export interface InstructionGuard {
  /** Removes the instruction paths that appeared below the roots; returns them. */
  stop(): string[];
}

export function guardNestedInstructions(
  roots: readonly string[],
  onRemoved: (path: string) => void,
): InstructionGuard {
  const before = new Set(roots.flatMap(nestedInstructionPaths));
  return {
    stop() {
      const removed: string[] = [];
      for (const path of roots.flatMap(nestedInstructionPaths)) {
        if (before.has(path)) continue;
        try {
          rmSync(path, { recursive: true, force: true });
          removed.push(path);
          onRemoved(path);
        } catch {
          // Left in place; logged by the caller's absence of a removal.
        }
      }
      return removed;
    },
  };
}
