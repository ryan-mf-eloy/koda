import type { RunState } from '@koda/contracts/entities/session';
import type { EngineCtx } from '../runs/context';
import type { RunnerCommits } from './ports';

/**
 * What the driver learns from other writers, read after each commit (`feed.appended`): a run it
 * parked on its own approval leaving `waiting_*` (A answered it), and a steer of a run it drives
 * (S appended `run.steered`, L06 §5.5). One indexed read per watched run per commit.
 */

export interface RunWatch {
  /** Resolves with the run's state once it is no longer `waiting_approval`/`waiting_input`. */
  settled(runId: string, signal: AbortSignal): Promise<RunState | 'aborted'>;
  /** Calls `onSteer` for each `run.steered` of the run appended after now; returns the stop. */
  steers(runId: string, onSteer: () => void): () => void;
  /** Last `run.steered` seq of the run (0 when none). */
  lastSteer(runId: string): number;
  close(): void;
}

const WAITING: ReadonlySet<string> = new Set(['waiting_approval', 'waiting_input']);

export function createRunWatch(ctx: EngineCtx, commits: RunnerCommits): RunWatch {
  const status = ctx.db.conn.prepare('select status from runs where id = ?').pluck();
  const steerSeq = ctx.db.conn
    .prepare(
      "select coalesce(max(seq), 0) from session_events where run_id = ? and type = 'run.steered'",
    )
    .pluck();
  const waits = new Set<{ runId: string; done: (state: RunState | 'aborted') => void }>();
  const steers = new Map<string, { seq: number; onSteer: () => void }>();
  const lastSteer = (runId: string) => steerSeq.get(runId) as number;

  const check = () => {
    for (const wait of [...waits]) {
      const state = status.get(wait.runId) as RunState | undefined;
      if (state === undefined || !WAITING.has(state)) wait.done(state ?? 'cancelled');
    }
    for (const [runId, entry] of steers) {
      const seq = lastSteer(runId);
      if (seq > entry.seq) {
        entry.seq = seq;
        entry.onSteer();
      }
    }
  };
  const off = commits.onCommit(check);

  return {
    settled(runId, signal) {
      return new Promise((resolve) => {
        const entry = {
          runId,
          done(state: RunState | 'aborted') {
            waits.delete(entry);
            signal.removeEventListener('abort', onAbort);
            resolve(state);
          },
        };
        const onAbort = () => entry.done('aborted');
        if (signal.aborted) {
          resolve('aborted');
          return;
        }
        signal.addEventListener('abort', onAbort);
        waits.add(entry);
        check();
      });
    },
    steers(runId, onSteer) {
      steers.set(runId, { seq: lastSteer(runId), onSteer });
      return () => {
        if (steers.get(runId)?.onSteer === onSteer) steers.delete(runId);
      };
    },
    lastSteer,
    close() {
      off();
      for (const wait of [...waits]) wait.done('aborted');
      steers.clear();
    },
  };
}
