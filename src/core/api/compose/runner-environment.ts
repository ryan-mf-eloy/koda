import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import type { ContextRun, EnvironmentFacts, EnvironmentRead } from '../../context';
import { isKodaError } from '../../kernel';
import type { M3Area } from './m3';
import type { HostRunsService } from './m10-host-runs';
import type { Kernel } from './types';

/** What a run is told about the place where it works (L07 §5.1 rows 4 and 6). */

/** Well over the 8,000 tokens that the context takes of it. */
const MOST = 128 * 1024;
const FILES = ['AGENTS.md', 'CLAUDE.md'] as const;

/** Undefined for everything that is not a plain file. A link could lead to any file. */
function plainText(path: string): string | undefined {
  try {
    const flags = constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0);
    const fd = openSync(path, flags);
    try {
      if (!fstatSync(fd).isFile()) return undefined;
      const bytes = Buffer.alloc(MOST);
      return new TextDecoder().decode(bytes.subarray(0, readSync(fd, bytes, 0, MOST, 0)));
    } finally {
      closeSync(fd);
    }
  } catch {
    return undefined;
  }
}

function projectInstructions(root: string): EnvironmentFacts['projectInstructions'] {
  for (const file of FILES) {
    const text = plainText(join(root, file));
    if (text !== undefined) return { file, text };
  }
  return null;
}

export function runEnvironment(
  k: Kernel,
  deps: {
    /** Refuses the checkout of a project without trust, so nothing of it reaches the model. */
    scope: M3Area['guardrails']['scope'];
    /** This computer, read once by compose. */
    machine: { os: string; hostAlias: string };
    hosts?: () => Pick<HostRunsService, 'about'>;
  },
): EnvironmentRead {
  const branchOf = k.db.conn.prepare('select branch from worktrees where id = ?').pluck();
  const { os, hostAlias } = deps.machine;
  /** The numbers of an old context are still read after its checkout went. No step starts there. */
  function scopeOf({ runId, sessionId, agentId }: ContextRun) {
    try {
      return deps.scope(runId, sessionId, agentId);
    } catch (error) {
      if (isKodaError(error)) return null;
      throw error;
    }
  }
  return {
    forRun(run) {
      const scope = scopeOf(run);
      const host = scope?.hostId ? deps.hosts?.().about(scope.hostId) : undefined;
      if (scope && host)
        // Its checkouts are read over the network, and a context is made at once.
        return {
          ...host,
          workingDirectory: scope.cwd,
          outputDir: scope.outputDir,
          branch: null,
          projectInstructions: null,
        };
      const checkout = scope?.worktreeId;
      return {
        os,
        shell: os === 'win32' ? 'powershell' : 'bash',
        hostAlias,
        workingDirectory: scope?.cwd ?? null,
        branch: checkout ? ((branchOf.get(checkout) as string | null | undefined) ?? null) : null,
        projectInstructions: checkout && scope ? projectInstructions(scope.cwd) : null,
      };
    },
  };
}
