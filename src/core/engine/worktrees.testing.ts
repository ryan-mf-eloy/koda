import { expect } from 'vitest';
import type { Id } from '@koda/contracts/ids';
import type { GitCheckpoint } from '../code';
import { KodaError } from '../kernel';
import type { EngineHarness } from './runs/testing';
import { createGitSessions } from './checkpoints/git';

export function checkpointProject(h: EngineHarness, id: string, forkId: () => Id<'wtr'>) {
  const reads: string[] = [];
  const snapshots: string[] = [];
  const restored: unknown[] = [];
  const forks: string[] = [];
  const flags = {
    stale: false,
    timeoutStart: false,
    timeoutEnd: false,
    conflict: false,
    locked: false,
  };
  let index = 0;
  let onEnd = async () => {};
  const projects: ReturnType<Parameters<typeof createGitSessions>[1]> = {
    sessionTarget(tree) {
      if (flags.stale) throw new KodaError('code.untrusted');
      return {
        worktreeId: tree,
        repoId: 'r',
        root: '/local',
        mainRoot: '/local',
        hostId: null,
        format: 'sha256',
      };
    },
    async authorizeSession(tree) {
      return {
        ...projects.sessionTarget(tree),
        remoteHosts: ['origin.example'],
        valid: () => !flags.stale,
      };
    },
    async createCheckpoint(tree, { label, sessionId }): Promise<GitCheckpoint> {
      expect(tree).toBe(id);
      snapshots.push(label);
      const end = label === 'run-end';
      if (end) await onEnd();
      if (end ? flags.timeoutEnd : flags.timeoutStart)
        throw new KodaError('code.checkpoint_timeout');
      index++;
      return {
        ref: 'refs/koda/checkpoints/' + sessionId + '/' + index,
        treeSha: String(index).repeat(64),
        skipped: [{ path: 'large', size: 20 * 1024 * 1024 }],
      };
    },
    async withWriter(tree, fn) {
      expect(tree).toBe(id);
      flags.locked = true;
      try {
        return await fn();
      } finally {
        flags.locked = false;
      }
    },
    async changedPaths(tree, a, b) {
      expect(flags.locked).toBe(true);
      reads.push(tree, a, b);
      return ['edited', 'created'];
    },
    async restoreCheckpoint(tree, ref, input) {
      expect(flags.locked).toBe(true);
      restored.push({ tree, ref, ...input });
      if (flags.conflict) throw new KodaError('rewind.conflict');
    },
    async forkCheckpoint(tree, ref) {
      expect(tree).toBe(id);
      forks.push(ref);
      return {
        id: forkId(),
        repoId: h.ids.next('rep'),
        name: 'fork',
        branch: 'fork',
        baseBranch: 'main',
        state: 'ready',
        status: 'idle',
        primary: false,
        added: 0,
        removed: 0,
        sessionIds: [],
        setupState: 'none',
      };
    },
  };
  const git = createGitSessions(h.core.ctx, () => projects);

  return {
    git,
    reads,
    snapshots,
    restored,
    forks,
    flags,
    delayEnd(fn: () => Promise<void>) {
      onEnd = fn;
    },
  };
}
