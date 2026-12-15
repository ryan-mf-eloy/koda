import type { Approvals, KillSwitch } from '../../guardrails';
import type { ToolCallOutcome, ToolScope } from '../ports';
import type { ToolCtx, UntrustedMark } from '../registry/spec';
import { stripAnsi } from '../truncate/truncate';
import { event, setStatus } from './calls';
import type { ExecOutcome } from './execute';
import { finishCall, type FinishDeps } from './finish';
import type { PreparedCall } from './prepare';
import { outcomeUnknownOptions, REMOTE_NOTICE, terminatedNotice } from './unknown';

/** How an executed call ends (L08 §4.1 by cause and set; §6 "What the model gets"). */

export interface ConcludeDeps extends FinishDeps {
  approvals: Approvals;
  killSwitch: KillSwitch;
}

type Call = { runId: string; stepId: string; sessionId: string; agentId: string };

const EMPTY_DETAILS = { rows: [], external: false, global: false };

/** Marks a running call `unknown` and raises its one `outcome_unknown` approval. */
export function markUnknown(
  deps: ConcludeDeps,
  call: Omit<Call, 'agentId'>,
  executor: 'koda' | 'runtime',
) {
  deps.db.writeDurable((tx) => {
    const { approvalId } = deps.approvals.raise(
      {
        kind: 'outcome_unknown',
        runId: call.runId,
        stepId: call.stepId,
        details: EMPTY_DETAILS,
        options: outcomeUnknownOptions(executor),
        reasonCodes: [],
      },
      tx,
    );
    setStatus(deps.log, tx, call.stepId, 'unknown', deps.clock.now(), { approval_id: approvalId });
    event(deps.log, tx, call, 'tool.unknown', { stepId: call.stepId, runId: call.runId });
  });
  return { status: 'unknown' as const, modelResult: '', errorCode: 'run.outcome_unknown' };
}

/**
 * The mark of output that reached the model on a failed, timed-out or cancelled call (L08 §5.5,
 * AC 24; adv-m3 tools #5): a tool that always taints marks any partial output; any other tool
 * marks what its executor reported while it ran (a shell unsandboxed or one that reached the
 * network). No partial output: nothing remote reaches the model, nothing is marked.
 */
function partialMark(
  prepared: PreparedCall,
  partial: string,
  reported: UntrustedMark | null,
): UntrustedMark | null {
  if (partial === '') return null;
  if (prepared.spec.taints === true) return { source: prepared.spec.name, origin: prepared.target };
  return reported;
}

export async function conclude(
  deps: ConcludeDeps,
  call: Call,
  prepared: PreparedCall,
  scope: ToolScope,
  outcome: ExecOutcome,
): Promise<ToolCallOutcome> {
  const base = {
    call,
    maxTokens: prepared.spec.maxResultTokens,
    selfLimited: false,
    untrusted: null,
  };
  if (outcome.kind === 'result') {
    const { result } = outcome;
    const text =
      result.text ??
      (typeof result.output === 'string' ? result.output : JSON.stringify(result.output));
    const ctx: ToolCtx = {
      ...call,
      signal: new AbortController().signal,
      scope,
      clock: deps.clock,
      emitOutput: () => undefined,
    };
    const taints =
      typeof prepared.spec.taints === 'function'
        ? prepared.spec.taints(prepared.input, result, ctx)
        : prepared.spec.taints;
    const untrusted =
      result.untrusted !== undefined
        ? result.untrusted
        : taints
          ? { source: prepared.spec.name, origin: prepared.target }
          : null;
    return finishCall(deps, {
      ...base,
      status: 'done',
      errorCode: null,
      text,
      selfLimited: result.selfLimited ?? false,
      untrusted,
      extra: {
        added: result.added ?? null,
        removed: result.removed ?? null,
        exitCode: result.exitCode ?? null,
        viewKind: result.viewKind ?? null,
      },
      event: { type: 'tool.finished', payload: {} },
    });
  }
  // Partial output is shown as the tool printed it, without terminal escapes (L08 §5.4).
  const partial = stripAnsi(outcome.partial);
  const untrusted = partialMark(prepared, partial, outcome.untrusted);
  if (outcome.kind === 'error') {
    const code = outcome.error.code;
    const detail = outcome.error.detail ? `: ${outcome.error.detail}` : '';
    return finishCall(deps, {
      ...base,
      untrusted,
      status: 'failed',
      errorCode: code,
      text: `Error ${code}${detail}${partial ? `\n${partial}` : ''}`,
      event: { type: 'tool.failed', payload: { errorCode: code } },
    });
  }
  const seconds = Math.round(outcome.elapsedMs / 1000);
  if (prepared.unknownSet === 'remote-effect') return markUnknown(deps, call, 'koda');
  if (prepared.unknownSet === 'process') {
    return finishCall(deps, {
      ...base,
      untrusted,
      status: 'cancelled',
      errorCode: 'tool.terminated',
      text: `${partial}\n${terminatedNotice(seconds)}`,
      event: { type: 'tool.cancelled', payload: { reason: 'terminated' } },
    });
  }
  if (outcome.cause === 'timeout') {
    const notice = prepared.classes.includes('execute') ? `\n${REMOTE_NOTICE}` : '';
    return finishCall(deps, {
      ...base,
      untrusted,
      status: 'failed',
      errorCode: 'tool.timeout',
      text: `Error tool.timeout after ${seconds} s\n${partial}${notice}`,
      event: { type: 'tool.failed', payload: { errorCode: 'tool.timeout' } },
    });
  }
  return finishCall(deps, {
    ...base,
    untrusted,
    status: 'cancelled',
    errorCode: null,
    text: `Cancelled (${outcome.cause}).${partial ? `\n${partial}` : ''}`,
    event: { type: 'tool.cancelled', payload: { reason: outcome.cause } },
  });
}
