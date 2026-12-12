import type { Id } from '@koda/contracts/ids';
import type { Principal } from '@koda/contracts/principal';
import { KodaError } from '../../kernel';
import { requireMessage, type MessageRow } from '../messages/rows';
import { enqueueRun } from '../queue/enqueue';
import type { SendResult } from '../queue/send';
import { rewind } from '../sessions/rewind';
import { activeSession } from '../sessions/sessions';
import type { EngineCtx } from './context';
import { requireRun } from './rows';

/**
 * `runs.retry` (L06 §5.7). On the session's last agent message: a run with `trigger = 'retry'` and
 * the same input; its first agent message supersedes the old one (`version_of`). On an earlier
 * agent message: a rewind with `files: 'keep'` to the user message that started it, then that
 * message is sent again (`rewound: true`).
 */

const RETRYABLE = new Set(['complete', 'failed', 'stopped', 'steered']);

function agentMessageOf(
  ctx: EngineCtx,
  input: { messageId: string } | { runId: string },
): MessageRow {
  if ('messageId' in input) return requireMessage(ctx.db, input.messageId);
  requireRun(ctx.db, input.runId);
  const row = ctx.db.conn
    .prepare(
      `select * from messages where run_id = ? and author_kind = 'agent'
         and status <> 'superseded' order by ord desc limit 1`,
    )
    .get(input.runId) as MessageRow | undefined;
  if (!row) throw new KodaError('message.not_retryable', { params: { runId: input.runId } });
  return row;
}

export async function retry(
  ctx: EngineCtx,
  input: { messageId: string } | { runId: string },
  principal: Principal,
  send: (conversationId: string, text: string, principal: Principal) => SendResult,
): Promise<{ value: { runId: Id<'run'>; rewound: boolean }; changeSeq: number }> {
  const message = agentMessageOf(ctx, input);
  if (message.author_kind !== 'agent' || !RETRYABLE.has(message.status) || !message.run_id) {
    throw new KodaError('message.not_retryable', { params: { messageId: message.id } });
  }
  const run = requireRun(ctx.db, message.run_id);
  const active = activeSession(ctx.db, message.conversation_id);
  const later = ctx.db.conn
    .prepare(
      `select 1 from messages where conversation_id = ? and ord > ? and author_kind = 'agent'
         and branch = 'current' and status <> 'superseded' limit 1`,
    )
    .get(message.conversation_id, message.ord);
  if (!later && active?.id === message.session_id) {
    return ctx.db.write((tx) => {
      const agent = ctx.agents.get(run.agent_id);
      if (!agent) throw new KodaError('agent.not_found', { params: { id: run.agent_id } });
      const runId = enqueueRun(ctx, tx, {
        sessionId: message.session_id,
        conversationId: message.conversation_id,
        agent,
        principal,
        trigger: 'retry',
        retryOfRunId: run.id,
        ...(run.input_message_id ? { inputMessageId: run.input_message_id } : {}),
      });
      return {
        value: { runId, rewound: false },
        changeSeq: ctx.touch(tx, message.conversation_id),
      };
    });
  }
  if (!run.input_message_id) {
    throw new KodaError('message.not_retryable', { params: { messageId: message.id } });
  }
  const back = await rewind(
    ctx,
    { conversationId: message.conversation_id, toMessageId: run.input_message_id, files: 'keep' },
    principal,
  );
  const sent = send(message.conversation_id, back.value.composerText, principal);
  return { value: { runId: sent.runId, rewound: true }, changeSeq: sent.changeSeq };
}
