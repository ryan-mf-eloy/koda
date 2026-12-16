import type { EngineRuns } from '../../engine';
import { isKodaError } from '../../kernel';
import type { AgentInputsService } from '../../tools';
import type { Late } from './late';
import type { Kernel } from './types';

/**
 * U's agent inputs as `ask_user` and `request_decision` use them, moving the run through L06's
 * `waiting_input` (adv-m3 engine #4): opening a request is row 8 in the request's own transaction
 * (the run leaves `running` and its slot, §5.4); the answer is row 9 or 10 (row 23 while paused,
 * 23a while interrupted) and the expiry row 12b, applied when the call's wait ends. A request
 * closed by a steer or a stop moves nothing here: those commands move the run themselves. The run's
 * wall clock (L09 §5.12) stops while it waits on the person.
 */
export function inputRunsOf(
  k: Pick<Kernel, 'db' | 'logger'>,
  service: AgentInputsService,
  deps: {
    runs: Late<EngineRuns>;
    limits: { enterRunning(runId: string): void; leaveRunning(runId: string): void };
  },
): AgentInputsService {
  const runOf = k.db.conn.prepare('select run_id from agent_inputs where id = ?').pluck();
  const status = k.db.conn.prepare('select status from runs where id = ?').pluck();
  /** States an answer (or an expiry) of the run's input can move it from. */
  const FROM = {
    answered: new Set(['waiting_input', 'paused', 'interrupted']),
    input_expired: new Set(['waiting_input']),
  } as const;
  return {
    ...service,
    open(tx, request) {
      const opened = service.open(tx, request);
      deps.runs.get().transitions.apply(request.runId, 'input_requested', 'system', {}, tx);
      tx.afterCommit(() => deps.limits.leaveRunning(request.runId));
      return opened;
    },
    async wait(id, signal) {
      const outcome = await service.wait(id, signal);
      if (!k.db.conn.open) return outcome;
      const runId = runOf.get(id) as string | undefined;
      const event = outcome.answered
        ? 'answered'
        : outcome.reason === 'expired'
          ? 'input_expired'
          : null;
      if (runId === undefined) return outcome;
      try {
        if (event !== null)
          k.db.write((tx) => {
            const now = status.get(runId) as string | undefined;
            if (now !== undefined && FROM[event].has(now)) {
              deps.runs.get().transitions.apply(runId, event, 'system', {}, tx);
            }
          });
      } catch (error) {
        // The call still returns its outcome; the run stays where it is (logged, not thrown).
        if (!isKodaError(error)) throw error;
        k.logger.warn('input outcome did not move the run', { runId, code: error.code });
      }
      if (status.get(runId) === 'running') deps.limits.enterRunning(runId);
      return outcome;
    },
  };
}
