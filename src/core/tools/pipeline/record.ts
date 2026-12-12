import type { WriteTx } from '../../db';
import type { Decision } from '../../guardrails';
import type { ToolApprovals, ToolCallRequest, ToolSessionLog } from '../ports';
import { endCall, event, insertCall, setStatus } from './calls';
import { approvalKindFor } from './decision-facts';
import type { PreparedCall } from './prepare';

/** The rows and events written before a call can start (L08 §5.3 steps 1–5, §3.4). */

/** A call that never ran: unknown tool, invalid input, a stray `secret://`, or the 17th call. */
export function recordFailed(
  log: ToolSessionLog,
  tx: WriteTx,
  call: ToolCallRequest,
  f: { argsJson: string; argsDigest: string; errorCode: string; text: string; now: number },
) {
  insertCall(log, tx, {
    request: call,
    argsJson: f.argsJson,
    argsDigest: f.argsDigest,
    classes: [],
    unknownClass: false,
    target: null,
    viewKind: 'tool',
    now: f.now,
  });
  endCall(
    log,
    tx,
    call.stepId,
    {
      status: 'failed',
      errorCode: f.errorCode,
      preview: f.text.slice(0, 2000),
      resultBlob: null,
      resultBytes: null,
      truncated: false,
      lostBytes: null,
      untrusted: false,
      added: null,
      removed: null,
      exitCode: null,
      viewKind: null,
    },
    f.now,
  );
  event(log, tx, call, 'tool.failed', {
    stepId: call.stepId,
    runId: call.runId,
    errorCode: f.errorCode,
  });
}

/**
 * Steps 4–5 in one transaction: the `pending` row, `tool.requested`, the decision, the approval
 * (`always-allow` is not offered for `spend` or while the session is tainted, L09 §5.15), then
 * `tool.decided` and `tool.denied` or `awaiting_approval`. Returns the approval id, if any.
 */
export function recordDecision(
  deps: { log: ToolSessionLog; approvals: ToolApprovals },
  tx: WriteTx,
  call: ToolCallRequest,
  prepared: PreparedCall,
  decision: Decision,
  now: number,
): string | null {
  const { log } = deps;
  insertCall(log, tx, {
    request: call,
    argsJson: prepared.argsJson,
    argsDigest: prepared.argsDigest,
    classes: prepared.classes,
    unknownClass: prepared.unknownSet !== null,
    target: prepared.target,
    viewKind: prepared.viewKind,
    now,
  });
  const reasonCodes = [...decision.reasonCodes];
  tx.conn
    .prepare('update tool_calls set decision = ?, decision_reason = ? where step_id = ?')
    .run(decision.decision, reasonCodes[0] ?? null, call.stepId);
  let approvalId: string | null = null;
  if (decision.decision === 'ask') {
    // §5.8.1: the kind follows the reasons; only `tool` approvals ever offer "Always allow".
    const kind = approvalKindFor(reasonCodes);
    const always =
      kind === 'tool' && !prepared.classes.includes('spend') && decision.taint !== 'tainted';
    approvalId = deps.approvals.raise(
      {
        kind,
        runId: call.runId,
        stepId: call.stepId,
        details: decision.details ?? { rows: [], external: false, global: false },
        options: always ? ['allow-once', 'always-allow', 'deny'] : ['allow-once', 'deny'],
        reasonCodes,
        toolName: prepared.spec.name,
        classes: prepared.classes,
        target: prepared.target,
        // G decides whether "Always allow" is offered and which rule it creates (§5.2, §5.8.2).
        alwaysOffered: always && (decision.alwaysOffered ?? false),
        proposedRule: decision.proposedRule ?? null,
      },
      tx,
    ).approvalId;
  }
  event(log, tx, call, 'tool.decided', {
    stepId: call.stepId,
    runId: call.runId,
    decision: decision.decision,
    reasonCodes,
    ...(approvalId ? { approvalId } : {}),
  });
  if (decision.decision === 'deny') {
    setStatus(log, tx, call.stepId, 'denied', now, { error_code: 'guardrail.denied' });
    event(log, tx, call, 'tool.denied', { stepId: call.stepId, runId: call.runId, reasonCodes });
  } else if (approvalId) {
    setStatus(log, tx, call.stepId, 'awaiting_approval', now, { approval_id: approvalId });
  }
  return approvalId;
}
