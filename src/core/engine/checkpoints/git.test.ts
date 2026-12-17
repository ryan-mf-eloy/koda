import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GitCheckpoint } from '../../code';
import { migratedTestDb } from '../../db/testing';
import { KodaError } from '../../kernel';
import { requireRun } from '../runs/rows';
import { createSessionsService } from '../runs/service';
import { engineHarness, type EngineHarness } from '../runs/testing';
import { projectFixture } from '../worktrees.testing';
import { createGitSessions } from './git';

let h: EngineHarness;
let id: string;
const principal = 'local-desktop';
const signal = new AbortController().signal;

beforeEach(() => {
  h = engineHarness(migratedTestDb());
  id = projectFixture(h);
});
afterEach(async () => {
  h.core.scheduler.stop();
  await h.core.ctx.git?.drain();
  h.close();
});

function session(name: string, permissionMode: 'ask' | 'plan' = 'ask') {
  const { agentId } = h.addAgent(name, { permissionMode });
  const target = h.extraConversation(agentId);
  h.db.write((tx) =>
    tx.conn
      .prepare("UPDATE conversations SET kind='session',worktree_id=? WHERE id=?")
      .run(id, target),
  );
  return target;
}

function setup() {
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
        id: projectFixture(h),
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
  h.core.ctx.git = git;
  const service = createSessionsService(h.core, (key) => h.conversations.get(key));
  const conversationId = session('writer');
  async function turn(text: string) {
    const sent = h.send(conversationId, text);
    await git.begin(sent.runId, signal);
    h.core.transitions.apply(sent.runId, 'final', 'system');
    git.leave(sent.runId);
    await git.drain();
    return sent;
  }
  return {
    conversationId,
    git,
    service,
    reads,
    snapshots,
    restored,
    forks,
    flags,
    turn,
    delayEnd(fn: () => Promise<void>) {
      onEnd = fn;
    },
  };
}

describe('Git checkpoints and writer ownership', () => {
  it('L06 AC 21: records one start across reentry and keeps the last end tree through the rewind commit', async () => {
    const s = setup();
    const first = h.send(s.conversationId, 'first');
    await s.git.begin(first.runId, signal);
    s.git.leave(first.runId);
    await s.git.begin(first.runId, signal);
    h.core.transitions.apply(first.runId, 'final', 'system');
    s.git.leave(first.runId);
    await s.git.drain();
    await s.turn('next');
    expect(s.snapshots).toEqual(['run-start', 'run-end', 'run-start', 'run-end']);
    const checkpoint = h.db.conn
      .prepare('SELECT ref,end_ref,skipped_paths FROM checkpoints WHERE run_id=?')
      .get(first.runId) as { ref: string; end_ref: string; skipped_paths: string };
    expect(checkpoint.end_ref).toMatch(/\/2$/);
    expect(JSON.parse(checkpoint.skipped_paths)).toEqual([
      { path: 'large', size: 20 * 1024 * 1024 },
    ]);
    const result = await s.service.rewind(
      { conversationId: s.conversationId, toMessageId: first.messageId, files: 'restore' },
      principal,
    );
    expect(s.reads).toEqual([id, '1'.repeat(64), '4'.repeat(64)]);
    expect(s.restored).toEqual([
      {
        tree: id,
        ref: checkpoint.ref,
        endTreeSha: '4'.repeat(64),
        force: false,
        paths: ['edited', 'created'],
      },
    ]);
    expect(result.value).toMatchObject({
      restoredPaths: ['edited', 'created'],
      composerText: 'first',
    });
  });
  it('L06 AC 22: refuses conflicts before switching the transcript and passes a fresh digest to the final writer', async () => {
    const s = setup();
    const sent = await s.turn('one');
    const input = {
      conversationId: s.conversationId,
      toMessageId: sent.messageId,
      files: 'restore' as const,
    };
    s.flags.conflict = true;
    await expect(s.service.rewind(input, principal)).rejects.toMatchObject({
      code: 'rewind.conflict',
    });
    s.flags.conflict = false;
    const expectedConflictDigest = 'c'.repeat(64);
    await s.service.rewind({ ...input, force: true, expectedConflictDigest }, principal);
    expect(s.restored[1]).toMatchObject({ force: true, expectedConflictDigest });
  });
  it.each(['timeoutStart', 'timeoutEnd'] as const)(
    'L06 AC 22: %s leaves the run complete but forbids rewind restore',
    async (key) => {
      const s = setup();
      s.flags[key] = true;
      const sent = await s.turn('deadline');
      expect(h.status(sent.runId)).toBe('completed');
      await expect(
        s.service.rewind(
          { conversationId: s.conversationId, toMessageId: sent.messageId, files: 'restore' },
          principal,
        ),
      ).rejects.toMatchObject({ code: 'rewind.no_checkpoint' });
      expect(s.restored).toHaveLength(0);
    },
  );
  it('L06 AC 22: a retry cannot replace the expired start of the same user message', async () => {
    const s = setup();
    const { runId, messageId } = h.send(s.conversationId, 'first');
    await s.git.begin(runId, signal);
    const answer = h.core.writer.startAgentMessage(runId, requireRun(h.db, runId).agent_id);
    h.core.writer.delta(answer, 'text', 'first reply');
    h.core.writer.complete(answer, 'complete');
    h.core.transitions.apply(runId, 'final', 'system');
    s.git.leave(runId);
    await s.git.drain();
    h.clock.advance(14 * 86400000 + 1);
    const retried = await s.service.retry({ messageId: answer }, principal);
    const second = retried.value.runId;
    h.core.scheduler.pass();
    await s.git.begin(second, signal);
    h.core.transitions.apply(second, 'final', 'system');
    s.git.leave(second);
    await s.git.drain();
    await expect(
      s.service.rewind(
        { conversationId: s.conversationId, toMessageId: messageId, files: 'restore' },
        principal,
      ),
    ).rejects.toMatchObject({ code: 'rewind.no_checkpoint' });
    expect(s.restored).toHaveLength(0);
  });
  it('L20 AC 19: the end checkpoint fences another writer while read-only work can start', async () => {
    const s = setup();
    let release!: () => void;
    const barrier = new Promise<void>((r) => {
      release = r;
    });
    s.delayEnd(() => barrier);
    let nextId: string;
    try {
      const first = h.send(s.conversationId, 'first');
      await s.git.begin(first.runId, signal);
      h.core.transitions.apply(first.runId, 'final', 'system');
      s.git.leave(first.runId);
      await Promise.resolve();
      nextId = h.send(session('blocked'), 'later').runId;
      expect(h.run(nextId)).toMatchObject({ status: 'held', hold_reason: 'worktree-busy' });
      const reader = h.send(session('read', 'plan'), 'read');
      await s.git.begin(reader.runId, signal);
      expect(h.status(reader.runId)).toBe('running');
      expect(s.snapshots).toEqual(['run-start', 'run-end']);
    } finally {
      release();
    }
    await s.git.drain();
    h.core.scheduler.pass();
    expect(h.status(nextId)).toBe('running');
  });
  it('uses the saved user checkpoint for a fork and binds the independent checkout', async () => {
    const s = setup();
    const first = await s.turn('before');
    const copy = await s.service.fork({ fromMessageId: first.messageId }, principal);
    expect(s.forks[0]).toMatch(/\/1$/);
    expect(copy.value.worktreeId).toBeDefined();
    expect(copy.value.worktreeId).not.toBe(id);
  });
});
