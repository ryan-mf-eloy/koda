import type { ProjectAccess } from '../../code';
import { isKodaError, KodaError } from '../../kernel';
import type { EngineCtx } from '../runs/context';
import { countSlots } from '../scheduler/slots';
import type { RewindInput } from '../sessions/rewind';
import { gitStore, type GitRun } from './git-store';

type Checkout = Pick<
  ProjectAccess,
  | 'sessionTarget'
  | 'createCheckpoint'
  | 'forkCheckpoint'
  | 'changedPaths'
  | 'restoreCheckpoint'
  | 'withWriter'
>;

export interface RunGitSessions {
  begin(runId: string, signal: AbortSignal): Promise<void> | undefined;
  leave(runId: string): void;
  finish(runId: string): void;
  busy(worktreeId: string): boolean;
  drain(): Promise<void>;
  restore<T>(
    worktreeId: string,
    runs: string[],
    input: RewindInput,
    commit: (paths: string[]) => T,
  ): Promise<T>;
  fork<T>(worktreeId: string, messageId: string, create: (newTree: string) => T): Promise<T>;
}

interface Pending {
  done: Promise<void>;
  release: () => void;
}

function pending(): Pending {
  let release!: () => void;
  const done = new Promise<void>((r) => {
    release = r;
  });
  return { done, release };
}

export function createGitSessions(ctx: EngineCtx, projects: () => Checkout): RunGitSessions {
  const store = gitStore(ctx);
  const active = new Map<string, Pending>();
  const finishing = new Map<string, Promise<void>>();
  const restoring = new Set<string>();
  const busy = (tree: string) => finishing.has(tree) || restoring.has(tree);

  async function capture(run: GitRun, label: 'run-start' | 'run-end', signal?: AbortSignal) {
    try {
      return await projects().createCheckpoint(run.worktreeId, {
        sessionId: run.sessionId,
        label,
        ...(signal ? { signal } : {}),
      });
    } catch (e) {
      if (isKodaError(e) && e.code === 'code.checkpoint_timeout') return null;
      throw e;
    }
  }

  function begin(runId: string, signal: AbortSignal) {
    const run = store.resolve(runId);
    if (!run) return undefined;
    projects().sessionTarget(run.worktreeId);
    if (run.mode === 'plan') return undefined;
    if (busy(run.worktreeId)) throw new KodaError('conversation.busy');
    active.set(runId, pending());
    if (store.resumed(run)) return undefined;
    return capture(run, 'run-start', signal).then((snapshot) => {
      signal.throwIfAborted();
      projects().sessionTarget(run.worktreeId);
      store.start(run, snapshot);
    });
  }

  function leave(runId: string) {
    active.get(runId)?.release();
    active.delete(runId);
  }

  async function seal(run: GitRun) {
    await active.get(run.id)?.done;
    if (!ctx.db.conn.open || !store.current(run)) return;
    const snapshot = await capture(run, 'run-end').catch((error: unknown) => {
      ctx.logger?.warn('git checkpoint unavailable', {
        runId: run.id,
        code: isKodaError(error) ? error.code : 'core.internal',
      });
      return null;
    });
    if (ctx.db.conn.open) store.finish(run, snapshot);
  }

  function finish(runId: string) {
    const run = store.resolve(runId);
    if (!run || run.mode === 'plan') return;
    if (!active.has(run.id)) {
      const previous = store.current(run);
      if (!previous || previous.end_tree_sha || previous.pruned_at !== null) return;
    }
    const tree = run.worktreeId;
    if (finishing.has(tree)) return;
    const task = seal(run)
      .catch((error: unknown) => {
        ctx.logger?.warn('could not persist checkpoint', {
          runId,
          code: isKodaError(error) ? error.code : 'core.internal',
        });
      })
      .finally(() => {
        finishing.delete(tree);
        if (ctx.db.conn.open) ctx.poke();
      });
    finishing.set(tree, task);
  }

  async function restore<T>(
    tree: string,
    runs: string[],
    input: RewindInput,
    commit: (paths: string[]) => T,
  ) {
    await finishing.get(tree);
    if (busy(tree) || countSlots(ctx.db).writers.has(tree))
      throw new KodaError('conversation.busy');
    restoring.add(tree);
    try {
      const p = projects();
      return await p.withWriter(tree, async () => {
        const { ref, from, to } = store.restoreRange(tree, runs, input.toMessageId);
        const paths = await p.changedPaths(tree, from, to);
        await p.restoreCheckpoint(tree, ref, {
          paths,
          endTreeSha: to,
          force: input.force === true,
          ...(input.expectedConflictDigest !== undefined
            ? { expectedConflictDigest: input.expectedConflictDigest }
            : {}),
        });
        return commit(paths);
      });
    } finally {
      restoring.delete(tree);
      if (ctx.db.conn.open) ctx.poke();
    }
  }

  async function fork<T>(tree: string, messageId: string, create: (newTree: string) => T) {
    await finishing.get(tree);
    const p = projects();
    const { sessionId, ref } = store.forkSource(tree, messageId);
    const source = ref ?? (await p.createCheckpoint(tree, { sessionId, label: 'run-end' })).ref;
    const copy = await p.forkCheckpoint(tree, source, new AbortController().signal);
    p.sessionTarget(copy.id);
    return create(copy.id);
  }

  return {
    begin,
    leave,
    finish,
    busy,
    restore,
    fork,
    async drain() {
      await Promise.all(finishing.values());
    },
  };
}
