import type { MessageBlockEntity } from '@koda/contracts/entities/message-blocks';
import type { Id } from '@koda/contracts/ids';
import { appendMessage, nextOrd } from '../messages/append';
import type { EngineCtx } from '../runs/context';
import { requireRun } from '../runs/rows';
import { ensureActive } from '../sessions/sessions';
import type { Deliveries } from './ports';

/** Test-only: the delivery port over real messages, enough to see what a worker posts. */
export function testDeliveries(
  ctx: EngineCtx,
  options: { refuse?: () => boolean } = {},
): Deliveries {
  return {
    post(tx, input) {
      if (options.refuse?.()) return { status: 'refused', code: 'conversation.not_found' };
      const session = ensureActive(ctx, tx, input.conversationId, 'system');
      const from =
        'fromMessageId' in input.content
          ? (JSON.parse(
              tx.conn
                .prepare('select blocks from messages where id = ?')
                .pluck()
                .get(input.content.fromMessageId) as string,
            ) as MessageBlockEntity[])
          : input.content.blocks;
      const messageId = ctx.ids.next('msg');
      const principal = `agent:${input.agentId}` as const;
      appendMessage(
        ctx.log,
        tx,
        session.id,
        {
          messageId,
          ord: nextOrd(tx, input.conversationId),
          author: { kind: 'agent', agentId: input.agentId as Id<'agt'> },
          blocks: from.filter((b) => b.type === 'text' || b.type === 'artifact'),
          runId: input.runId,
        },
        principal as Parameters<typeof appendMessage>[4],
      );
      ctx.log.append(tx, session.id, {
        type: 'message.completed',
        principal: 'system',
        runId: input.runId,
        messageId,
        payload: { messageId, status: 'complete' },
      });
      ctx.taint.seed(requireRun(tx, input.runId).session_id, session.id, tx);
      return { status: 'posted', messageId, sessionId: session.id };
    },
  };
}
