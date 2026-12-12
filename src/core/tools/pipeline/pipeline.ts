import type { ApprovalAnswer } from '@koda/contracts/entities/approval';
import type { ReasonCode } from '@koda/contracts/entities/guardrails';
import type { Db } from '../../db';
import type { KillSwitch } from '../../guardrails';
import type { FaultPoints } from '../../kernel/faults';
import type { Clock, RandomSource } from '../../kernel';
import type { SecretRedactor } from '../../secrets';
import type {
  ReplayArgs,
  ToolApprovals,
  ToolArgsSealer,
  ToolCallOutcome,
  ToolCallRequest,
  ToolGuardrails,
  ToolPipeline,
  ToolScope,
  ToolScopes,
  ToolSessionLog,
  ToolTaint,
} from '../ports';
import type { Registry } from '../registry/registry';
import type { ResultStore } from '../result-store/result-store';
import { event, readCall, setStatus, type CallRow } from './calls';
import { conclude, markUnknown, type ConcludeDeps } from './conclude';
import { createInFlight, executeCall, touchKeys } from './execute';
import { asKodaError } from '../../kernel';
import { decisionInput, prepareCall, type PreparedCall } from './prepare';
import { recordDecision, recordFailed } from './record';
import { createReplayStore } from './replay';
import { assertReplayIdentity, createReplayRuns } from './replay-runs';
import { touchLoaded } from '../meta/tool-search';
import { recoverInterrupted, resolveUnknown, type Resolution } from './resolve';
import { runStep } from './step';
import { storedModelResult } from './stored-result';

/** The call pipeline of L08 §5.3 (steps 1–8) and the call state machine of §4.1. */

export interface PipelineDeps {
  db: Db;
  clock: Clock;
  random: RandomSource;
  faults: FaultPoints;
  registry: Registry;
  log: ToolSessionLog;
  guardrails: ToolGuardrails;
  approvals: ToolApprovals;
  taint: ToolTaint;
  killSwitch: KillSwitch;
  scopes: ToolScopes;
  results: ResultStore;
  redactor: SecretRedactor;
  /** Seals the exact args of a replayable call (L08 §5.6 "Replay"); none: kept in memory. */
  sealer?: ToolArgsSealer | undefined;
  /**
   * A's identical-call rule (L09 §5.12, AC 29): `repeated_call` returns `guardrail.repeated_call`
   * unexecuted; `loop_detected` returns `limit.reached` unexecuted and the driver fails the run.
   */
  /** Absent (unit tests): calls start whatever the run's state. */
  runGate?: RunGate | undefined;
  limits?: {
    beforeToolCall(
      runId: string,
      call: { toolName: string; argsDigest: string },
    ): { kind: 'ok' | 'repeated_call' | 'loop_detected' | 'approval' };
  };
}

/**
 * L06 rows 10, 17–23 (adv-m3 r2 N1): no call of a run that is not `running` starts. The gate waits
 * until the run is `running` again (`running`), terminal (`ended`) or the call's signal aborts.
 */
export interface RunGate {
  untilRunning(runId: string, signal: AbortSignal): Promise<'running' | 'ended' | 'aborted'>;
}

export interface Pipeline extends ToolPipeline {
  /** One step's calls in emission order (parallel reads, at most 16 calls; core6#8). */
  runStep(calls: readonly ToolCallRequest[], signal: AbortSignal): Promise<ToolCallOutcome[]>;
  /** `outcome_unknown` answered `happened` or `skip` (A calls it with the answer). */
  resolveUnknown(stepId: string, answer: Resolution): ToolCallOutcome;
  /** `run_again`: the same step id and idempotency key, only while the run is non-terminal. */
  runAgain(call: ToolCallRequest, signal: AbortSignal): Promise<ToolCallOutcome>;
  /** Boot (V): open calls found `running` become `unknown` (any set) or `failed`. */
  recoverInterrupted(): { stepId: string; status: 'unknown' | 'failed' }[];
  /**
   * The exact args of a recorded call (`run_again`, Retry, a Retry's fresh `decide`; adv-m3
   * round 2 tools N7): unsealed and checked against `args_digest`, never the redacted copy.
   */
  replayArgs(stepId: string): ReplayArgs;
}

export function createToolPipeline(deps: PipelineDeps): Pipeline {
  const replay = createReplayStore(deps);
  const cd: ConcludeDeps = { ...deps, replayable: (stepId) => replay.available(stepId) };
  // Executors that outlived their abort (adv-m3 tools #10): `run_again` waits for them.
  const inFlight = createInFlight();
  const reject = (status: 'denied' | 'cancelled', code: string, text: string): ToolCallOutcome => ({
    status,
    modelResult: text,
    errorCode: code,
  });

  const ctxFor = (call: ToolCallRequest, scope: ToolScope, signal: AbortSignal) => ({
    runId: call.runId,
    stepId: call.stepId,
    sessionId: call.sessionId,
    agentId: call.agentId,
    signal,
    scope,
    clock: deps.clock,
    emitOutput: () => undefined,
  });

  const exposedNames = () => deps.registry.specs().map((s) => s.name);
  const runStatus = deps.db.conn.prepare('select status from runs where id = ?').pluck();

  async function start(
    call: ToolCallRequest,
    prepared: PreparedCall,
    scope: ToolScope,
    signal: AbortSignal,
    admitted?: () => void,
    gated = true,
  ) {
    // A paused, held or waiting run starts no call: it waits here, holding the step's later calls
    // (they launch only once this one is admitted), until the run is `running` again.
    const gate = gated && deps.runGate ? await deps.runGate.untilRunning(call.runId, signal) : null;
    if (deps.killSwitch.isEngaged() || signal.aborted || gate === 'ended') {
      admitted?.();
      const reason = deps.killSwitch.isEngaged() ? 'killed' : 'stop';
      deps.db.write((tx) => {
        setStatus(deps.log, tx, call.stepId, 'cancelled', deps.clock.now(), {
          error_code: reason === 'killed' ? 'guardrail.killed' : null,
        });
        event(deps.log, tx, call, 'tool.cancelled', {
          stepId: call.stepId,
          runId: call.runId,
          reason,
        });
      });
      return reject(
        'cancelled',
        reason === 'killed' ? 'guardrail.killed' : 'run.user_stopped',
        `Cancelled (${reason}).`,
      );
    }
    // A hung executor of an earlier call on the same path or target (its abort grace over) is
    // never overlapped: wait for it, bounded by this call's timeout, else fail (round 2 #10).
    const busy = inFlight.touching(touchKeys(prepared));
    if (busy && !(await settledWithin(busy, prepared.timeoutMs))) {
      admitted?.();
      return failBusy(call, prepared);
    }
    const write = prepared.unknownSet
      ? deps.db.writeDurable.bind(deps.db)
      : deps.db.write.bind(deps.db);
    write((tx) => {
      setStatus(deps.log, tx, call.stepId, 'running', deps.clock.now());
      touchLoaded(tx, call.sessionId, prepared.spec.name, deps.clock.now());
      event(deps.log, tx, call, 'tool.started', {
        stepId: call.stepId,
        runId: call.runId,
        idempotencyKey: call.stepId,
        activityKey: prepared.spec.view.activityKey,
      });
    });
    admitted?.();
    deps.faults.hit('tool.afterStarted');
    const outcome = await executeCall({ ...deps, inFlight }, call, prepared, scope, signal);
    deps.faults.hit('tool.beforeFinished');
    return conclude(cd, call, prepared, scope, outcome);
  }

  async function settledWithin(busy: Promise<void>, ms: number): Promise<boolean> {
    let cancel: (() => void) | undefined;
    const bound = new Promise<false>((resolve) => {
      cancel = deps.clock.setTimer(ms, () => resolve(false));
    });
    const done = await Promise.race([busy.then(() => true as const), bound]);
    cancel?.();
    return done;
  }

  function failBusy(call: ToolCallRequest, prepared: PreparedCall): ToolCallOutcome {
    const seconds = Math.round(prepared.timeoutMs / 1000);
    const text = `Error tool.timeout: an earlier call on the same target is still running after ${seconds} s; this call did not run. Re-check its state before retrying.`;
    deps.db.write((tx) => {
      setStatus(deps.log, tx, call.stepId, 'failed', deps.clock.now(), {
        error_code: 'tool.timeout',
        result_preview: text,
      });
      event(deps.log, tx, call, 'tool.failed', {
        stepId: call.stepId,
        runId: call.runId,
        errorCode: 'tool.timeout',
      });
    });
    return { status: 'failed', modelResult: text, errorCode: 'tool.timeout' };
  }

  async function afterApproval(
    call: ToolCallRequest,
    approvalId: string,
    signal: AbortSignal,
    admitted?: () => void,
  ) {
    const answer: ApprovalAnswer | 'expired' | 'cancelled' = await deps.approvals.wait(
      approvalId,
      signal,
    );
    if (answer === 'allow-once' || answer === 'always-allow') {
      // L06 rows 10, 23 (adv-m3 engine #7, r2 N1): an answer that left the run paused or held
      // runs nothing now. The call waits in `start` until the run is `running` again; a quit
      // meanwhile leaves it `awaiting_approval` with its answered approval for the next start.
      if (deps.runGate) {
        const gate = await deps.runGate.untilRunning(call.runId, signal);
        if (gate === 'aborted' && (signal.reason === 'quit' || signal.reason === 'drain')) {
          admitted?.();
          return { status: 'awaiting_approval' as const, modelResult: '', errorCode: null };
        }
      } else if (runStatus.get(call.runId) !== 'running') {
        admitted?.();
        return { status: 'awaiting_approval' as const, modelResult: '', errorCode: null };
      }
      return runApproved(call, signal, admitted);
    }
    return denyAnswered(call, answer, signal, admitted);
  }

  /** The call after an answer that did not allow it: denied, expired or cancelled. */
  function denyAnswered(
    call: ToolCallRequest,
    answer: ApprovalAnswer | 'expired' | 'cancelled',
    signal: AbortSignal,
    admitted?: () => void,
    reasons?: readonly ReasonCode[],
  ): ToolCallOutcome {
    admitted?.();
    if (answer === 'cancelled' && (signal.reason === 'quit' || signal.reason === 'drain')) {
      // Quit or drain: the approval and the row survive the restart (L08 AC 22).
      return { status: 'awaiting_approval' as const, modelResult: '', errorCode: null };
    }
    const cancelled = answer === 'cancelled';
    const reasonCodes = reasons ?? [answer === 'expired' ? 'approval_expired' : 'user_denied'];
    deps.db.write((tx) => {
      setStatus(deps.log, tx, call.stepId, cancelled ? 'cancelled' : 'denied', deps.clock.now(), {
        error_code: cancelled ? null : 'guardrail.denied',
      });
      if (cancelled)
        event(deps.log, tx, call, 'tool.cancelled', {
          stepId: call.stepId,
          runId: call.runId,
          reason: 'stop',
        });
      else
        event(deps.log, tx, call, 'tool.denied', {
          stepId: call.stepId,
          runId: call.runId,
          reasonCodes,
        });
    });
    return cancelled
      ? reject('cancelled', 'run.user_stopped', 'Cancelled (stop).')
      : reject(
          'denied',
          'guardrail.denied',
          `Error guardrail.denied: ${reasonCodes.join(', ') || 'denied'}`,
        );
  }

  async function resume(
    row: CallRow,
    call: ToolCallRequest,
    signal: AbortSignal,
    admitted?: () => void,
  ): Promise<ToolCallOutcome> {
    if (row.status === 'awaiting_approval' && row.approval_id) {
      assertReplayIdentity(row, call);
      return afterApproval(call, row.approval_id, signal, admitted);
    }
    admitted?.();
    // Rebuilt as the model first got it: truncated and enveloped (adv-m3 tools #15).
    return {
      status: row.status,
      modelResult: await storedModelResult(deps, row),
      errorCode: row.error_code,
    };
  }

  async function runOne(
    call: ToolCallRequest,
    signal: AbortSignal,
    admitted?: () => void,
  ): Promise<ToolCallOutcome> {
    const existing = readCall(deps.db, call.stepId);
    if (existing) return resume(existing, call, signal, admitted);
    const scope = await deps.scopes.forRun(call.runId, call.sessionId, call.agentId);
    const prepared = await prepareCall(
      { ...deps, exposedNames },
      call,
      ctxFor(call, scope, signal),
    );
    const now = deps.clock.now();
    if (prepared.kind === 'rejected') {
      admitted?.();
      deps.db.write((tx) =>
        recordFailed(deps.log, tx, call, { ...prepared, text: prepared.modelText, now }),
      );
      return { status: 'failed', modelResult: prepared.modelText, errorCode: prepared.errorCode };
    }
    const limit = deps.limits?.beforeToolCall(call.runId, {
      toolName: prepared.spec.name,
      argsDigest: prepared.argsDigest,
    }).kind;
    if (limit === 'repeated_call' || limit === 'loop_detected') {
      admitted?.();
      const errorCode = limit === 'repeated_call' ? 'guardrail.repeated_call' : 'limit.reached';
      const text =
        limit === 'repeated_call'
          ? 'Error guardrail.repeated_call: the same call ran too many times in a row; this call did not run.'
          : 'Error limit.reached: loop_detected; this call did not run.';
      deps.db.write((tx) =>
        recordFailed(deps.log, tx, call, { ...prepared, errorCode, text, now }),
      );
      return { status: 'failed', modelResult: text, errorCode };
    }
    const input = decisionInput(call, prepared);
    const decision = deps.guardrails.decide(input);
    const approvalId = deps.db.write((tx) => {
      const id = recordDecision(deps, tx, call, prepared, decision, now);
      deps.guardrails.recordDecision(tx, input, decision, id);
      // A call that may be replayed keeps its exact args sealed (L08 §5.6 "Replay", N7).
      if (decision.decision !== 'deny' && (id !== null || prepared.unknownSet !== null)) {
        replay.sweep(tx);
        replay.keep(tx, call.stepId, call.args, prepared.argsJson);
      }
      return id;
    });
    if (decision.decision === 'deny') {
      admitted?.();
      return reject(
        'denied',
        'guardrail.denied',
        `Error guardrail.denied: ${decision.reasonCodes.join(', ') || 'denied'}`,
      );
    }
    if (approvalId !== null) return afterApproval(call, approvalId, signal, admitted);
    return start(call, prepared, scope, signal, admitted);
  }

  const { runAgain, runApproved } = createReplayRuns({
    deps,
    replay,
    inFlight,
    exposedNames,
    ctxFor,
    start,
    denyAnswered,
  });

  return {
    run: (call, signal) => runOne(call, signal),
    runStep: (calls, signal) => runStep({ ...deps, runOne }, calls, signal),
    resolveUnknown: (stepId, answer) => resolveUnknown(deps, stepId, answer),
    async runAgain(call, signal) {
      assertReplayIdentity(readCall(deps.db, call.stepId), call);
      try {
        return await runAgain(call, signal);
      } catch (error) {
        // Never only a log line (N7): the call stays `unknown` and the user is asked again, with
        // why the run did not happen on the card.
        const row = readCall(deps.db, call.stepId);
        if (row?.status !== 'unknown') throw error;
        return markUnknown(cd, call, 'koda', asKodaError(error).code);
      }
    },
    replayArgs: (stepId) => replay.read(stepId),
    recoverInterrupted: () => {
      deps.db.write((tx) => replay.sweep(tx));
      return recoverInterrupted(deps, (call, executor) => markUnknown(cd, call, executor));
    },
  };
}
