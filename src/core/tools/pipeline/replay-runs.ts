import type { ApprovalAnswer } from '@koda/contracts/entities/approval';
import { KodaError } from '../../kernel';
import type { ToolCallOutcome, ToolCallRequest, ToolScope } from '../ports';
import { event, readCall, setStatus } from './calls';
import type { InFlight } from './execute';
import type { PipelineDeps } from './pipeline';
import { prepareCall, type PreparedCall } from './prepare';
import type { ReplayStore } from './replay';
import { resolveUnknown } from './resolve';
import type { ToolCtx } from '../registry/spec';

/**
 * The pipeline's replays of a recorded call (L08 §5.6 "Replay"; adv-m3 round 2 tools N7):
 * `run_again` and a resumed approval whose exact args cannot be read now. Both run the call
 * exactly as recorded, never the args a caller hands back.
 */

const NO_SIGNAL = new AbortController().signal;

export interface ReplayRunDeps {
  deps: PipelineDeps;
  replay: ReplayStore;
  inFlight: InFlight;
  exposedNames: () => string[];
  ctxFor(call: ToolCallRequest, scope: ToolScope, signal: AbortSignal): ToolCtx;
  runStatus: { get(runId: string): unknown };
  start(
    call: ToolCallRequest,
    prepared: PreparedCall,
    scope: ToolScope,
    signal: AbortSignal,
    admitted?: () => void,
  ): Promise<ToolCallOutcome>;
  denyAnswered(
    call: ToolCallRequest,
    answer: ApprovalAnswer | 'expired' | 'cancelled',
    signal: AbortSignal,
    admitted?: () => void,
  ): ToolCallOutcome;
}

export function createReplayRuns(r: ReplayRunDeps) {
  const { deps, replay, inFlight, exposedNames, ctxFor, runStatus, start, denyAnswered } = r;
  /**
   * `run_again` (L06 §6.2): the same step id with the exact args it was recorded with, after the
   * first execution has settled. Throws when it cannot run; the caller re-asks.
   */
  async function runAgain(call: ToolCallRequest, signal: AbortSignal): Promise<ToolCallOutcome> {
    const exact = replay.read(call.stepId);
    if (exact.kind === 'unavailable') {
      throw new KodaError(exact.code, { params: { reason: 'call_args' } });
    }
    const again = { ...call, args: exact.args };
    const scope = await deps.scopes.forRun(call.runId, call.sessionId, call.agentId);
    const prepared = await prepareCall(
      { ...deps, exposedNames },
      again,
      ctxFor(again, scope, NO_SIGNAL),
    );
    if (prepared.kind !== 'ok')
      return { status: 'failed', modelResult: prepared.modelText, errorCode: prepared.errorCode };
    // The same call only: the arguments the row was decided on (adv-m3 tools #10).
    const row = readCall(deps.db, call.stepId);
    if (row && row.args_digest !== prepared.argsDigest) {
      throw new KodaError('run.invalid_transition', { detail: 'run_again with other arguments' });
    }
    // Never overlap the first execution: wait (bounded by the call's timeout) for it to settle;
    // if it still runs, the user is asked again rather than starting a second one.
    if (inFlight.running(call.stepId)) {
      let cancel: (() => void) | undefined;
      const bound = new Promise<'bound'>((resolve) => {
        cancel = deps.clock.setTimer(prepared.timeoutMs, () => resolve('bound'));
      });
      const waited = await Promise.race([
        inFlight.settled(call.stepId).then(() => 'settled' as const),
        bound,
      ]);
      cancel?.();
      if (waited === 'bound') {
        throw new KodaError('run.invalid_transition', {
          detail: 'the previous execution is still running',
        });
      }
    }
    resolveUnknown(deps, call.stepId, 'run_again');
    return start(again, prepared, scope, signal);
  }

  /**
   * A recorded call waiting for its answer whose exact args cannot be read now (vault locked, or
   * gone): it waits for the answer as any call; allowed, it runs only if the args are readable
   * by then, else it fails with the catalogued code and never runs other arguments (N7).
   */
  async function unavailableAfterApproval(
    call: ToolCallRequest,
    approvalId: string,
    code: 'vault.locked' | 'vault.unreadable',
    signal: AbortSignal,
    admitted?: () => void,
  ): Promise<ToolCallOutcome> {
    const answer = await deps.approvals.wait(approvalId, signal);
    const allowed = answer === 'allow-once' || answer === 'always-allow';
    const exact = allowed ? replay.read(call.stepId) : null;
    if (exact?.kind === 'ok') {
      const again = { ...call, args: exact.args };
      const scope = await deps.scopes.forRun(call.runId, call.sessionId, call.agentId);
      const prepared = await prepareCall(
        { ...deps, exposedNames },
        again,
        ctxFor(again, scope, signal),
      );
      if (prepared.kind === 'ok') {
        if (runStatus.get(call.runId) !== 'running') {
          admitted?.();
          return { status: 'awaiting_approval', modelResult: '', errorCode: null };
        }
        return start(again, prepared, scope, signal, admitted);
      }
    }
    if (!allowed) return denyAnswered(call, answer, signal, admitted);
    admitted?.();
    const failed = exact?.kind === 'unavailable' ? exact.code : code;
    const text = `Error ${failed}: this call's exact arguments cannot be read now; it did not run.`;
    deps.db.write((tx) => {
      setStatus(deps.log, tx, call.stepId, 'failed', deps.clock.now(), {
        error_code: failed,
        result_preview: text,
      });
      event(deps.log, tx, call, 'tool.failed', {
        stepId: call.stepId,
        runId: call.runId,
        errorCode: failed,
      });
    });
    return { status: 'failed', modelResult: text, errorCode: failed };
  }

  return { runAgain, unavailableAfterApproval };
}
