import { isId } from '@koda/contracts/ids';
import type { ToolCallState } from '@koda/contracts/entities/tool';
import type { SessionEventType } from '@koda/contracts/entities/session-events';
import type { WriteTx } from '../../db';
import type { ToolSessionLog } from '../../tools';
import type { EngineCtx } from '../runs/context';

/**
 * `steps` rows (L06 §2.3): one per model call or tool call, `ord` in run order, the message whose
 * blocks the step feeds. L08's pipeline writes tool steps through `ToolSessionLog` (the copy of
 * `tool_calls.status`); the runner writes model steps. `runs.steps_count` follows the inserts.
 */

export type ModelStepStatus = 'done' | 'failed' | 'cancelled';

function insertStep(
  ctx: EngineCtx,
  tx: WriteTx,
  step: {
    runId: string;
    sessionId: string;
    stepId: string;
    kind: 'model' | 'tool';
    messageId: string | null;
    effort?: string | null;
  },
) {
  const ord = tx.conn
    .prepare('select coalesce(max(ord), -1) + 1 from steps where run_id = ?')
    .pluck()
    .get(step.runId) as number;
  tx.conn
    .prepare(
      `insert into steps (id, run_id, session_id, ord, kind, status, message_id, effective_effort,
         created_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      step.stepId,
      step.runId,
      step.sessionId,
      ord,
      step.kind,
      step.kind === 'model' ? 'running' : 'pending',
      step.messageId,
      step.effort ?? null,
      ctx.clock.now(),
    );
  tx.conn
    .prepare('update runs set steps_count = steps_count + 1, updated_at = ? where id = ?')
    .run(ctx.clock.now(), step.runId);
}

export function openModelStep(
  ctx: EngineCtx,
  tx: WriteTx,
  step: {
    runId: string;
    sessionId: string;
    stepId: string;
    messageId: string;
    effort: string | null;
  },
) {
  insertStep(ctx, tx, { ...step, kind: 'model' });
  ctx.log.append(tx, step.sessionId, {
    type: 'step.started',
    principal: 'system',
    runId: step.runId,
    stepId: step.stepId,
    payload: {
      stepId: step.stepId,
      kind: 'model',
      activityKey: 'agent.activity.thinking',
      ...(step.effort === null ? {} : { effectiveEffort: step.effort }),
    },
  });
}

export function finishModelStep(
  ctx: EngineCtx,
  tx: WriteTx,
  step: {
    runId: string;
    sessionId: string;
    stepId: string;
    status: ModelStepStatus;
    usageEventId: string | null;
    errorCode?: string | null;
  },
) {
  // The ledger's id, checked: a malformed one is left off the step rather than failing it.
  const usageEventId = isId('use', step.usageEventId) ? step.usageEventId : null;
  step = { ...step, usageEventId };
  tx.conn
    .prepare(
      `update steps set status = ?, usage_event_id = ?, error_code = ?, ended_at = ?
        where id = ?`,
    )
    .run(step.status, step.usageEventId, step.errorCode ?? null, ctx.clock.now(), step.stepId);
  ctx.log.append(tx, step.sessionId, {
    type: 'step.finished',
    principal: 'system',
    runId: step.runId,
    stepId: step.stepId,
    payload: {
      stepId: step.stepId,
      status: step.status,
      ...(step.usageEventId === null ? {} : { usageEventId: step.usageEventId }),
    },
  });
  if (step.usageEventId !== null) {
    ctx.log.append(tx, step.sessionId, {
      type: 'usage.recorded',
      principal: 'system',
      runId: step.runId,
      stepId: step.stepId,
      payload: { usageEventId: step.usageEventId },
    });
  }
}

/** S's side of L08's pipeline: step rows, their status copy and the session log. */
export function toolSessionLog(
  ctx: EngineCtx,
  messageOf: (runId: string) => string | null,
): ToolSessionLog {
  return {
    openToolStep(tx, step) {
      insertStep(ctx, tx, { ...step, kind: 'tool', messageId: messageOf(step.runId) });
    },
    setStepStatus(tx, stepId, status: ToolCallState, endedAt) {
      tx.conn
        .prepare('update steps set status = ?, ended_at = ? where id = ?')
        .run(status, endedAt, stepId);
    },
    append(
      tx,
      event: {
        sessionId: string;
        runId: string;
        stepId: string | null;
        type: SessionEventType;
        payload: Record<string, unknown>;
      },
    ) {
      ctx.log.append(tx, event.sessionId, {
        type: event.type,
        principal: 'system',
        runId: event.runId,
        stepId: event.stepId,
        payload: event.payload,
      });
    },
    // `sessions.events` has no `tool.output` item in contract 0.4: live output is not streamed.
    publishOutput: () => undefined,
  };
}
