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
