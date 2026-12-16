import type { WriteTx } from '../../db';
import { appendMessage, nextOrd } from '../messages/append';
import type { EngineCtx } from '../runs/context';
import type { RunFacts } from './model-step';

/** L06 §3.4: a translated notice in the same transaction as its routing event. */
export function modelNotice(
  ctx: EngineCtx,
  tx: WriteTx,
  run: RunFacts,
  key: string,
  params?: Record<string, string>,
): void {
  appendMessage(
    ctx.log,
    tx,
    run.sessionId,
    {
      messageId: ctx.ids.next('msg'),
      ord: nextOrd(tx, run.conversationId),
      author: { kind: 'system' },
      blocks: [],
      runId: run.runId,
      notice: { kind: 'run', key, ...(params ? { params } : {}) },
    },
    'system',
  );
}

export function adjustedEffort(ctx: EngineCtx, tx: WriteTx, run: RunFacts, to: string) {
  const seen = tx.conn
    .prepare(
      "select 1 from session_events where session_id = ? and type='model.effort_adjusted' limit 1",
    )
    .get(run.sessionId);
  if (seen) return;
  const { modelId, effort: from } = run;
  ctx.log.append(tx, run.sessionId, {
    type: 'model.effort_adjusted',
    principal: 'system',
    runId: run.runId,
    payload: { from, to, modelId },
  });
  modelNotice(ctx, tx, run, 'run.notice.model_effort_adjusted', { from, to, model: modelId });
}

export function crossingBlocked(ctx: EngineCtx, run: RunFacts, to: string) {
  ctx.db.write((tx) => {
    ctx.log.append(tx, run.sessionId, {
      type: 'model.fallback_blocked',
      principal: 'system',
      runId: run.runId,
      payload: { to, reason: 'crossing' },
    });
    modelNotice(ctx, tx, run, 'run.notice.model_fallback_blocked', { to });
  });
}
