import { parseEventPayload } from '@koda/contracts/events';
import type { Principal } from '@koda/contracts/principal';
import { KodaError } from '../../kernel';
import { appendMessage, nextOrd } from '../messages/append';
import type { EngineCtx } from '../runs/context';
import type { RunTransitions } from '../runs/ports';
import { requireConversation } from './maintenance';
import { ensureActive } from './sessions';

/**
 * `conversations.switchModel` (L06 §5.8), native → native at M3: the conversation's model changes
 * for the next run (`handoff: false`), `model.switched` and a `model-switched` notice go into the
 * active session, runs held on `usage-limit` are requeued (row 30), and one bus
 * `conversation.updated { changed: ['model'] }` is emitted after commit (criterion 48). A switch
 * across runtimes (a handoff) arrives with CLI runtimes (M6).
 */

export interface SwitchModelInput {
  id: string;
  modelId: string;
  providerConnectionId: string;
  effort?: string | undefined;
}

export function switchModel(
  ctx: EngineCtx,
  transitions: RunTransitions,
  input: SwitchModelInput,
  principal: Principal,
) {
  if (ctx.models && !ctx.models.isAvailable(input.modelId, input.providerConnectionId)) {
    throw new KodaError('model.unavailable', { params: { modelId: input.modelId } });
  }
  return ctx.db.write((tx) => {
    requireConversation(tx, input.id);
    const row = tx.conn
      .prepare(
        `select c.kind, c.lead_agent_id, c.model_id, c.origin from conversations c where c.id = ?`,
      )
      .get(input.id) as {
      kind: string;
      lead_agent_id: string | null;
      model_id: string | null;
      origin: string;
    };
    if (row.origin === 'import') throw new KodaError('conversation.read_only');
    const lead = row.lead_agent_id ? ctx.agents.get(row.lead_agent_id) : undefined;
    const from = row.model_id ?? lead?.modelId ?? input.modelId;
    tx.conn
      .prepare(
        `update conversations set model_id = ?, provider_connection_id = ?,
           effort = coalesce(?, effort), rev = rev + 1, updated_at = ? where id = ?`,
      )
      .run(
        input.modelId,
        input.providerConnectionId,
        input.effort ?? null,
        ctx.clock.now(),
        input.id,
      );
    const session = ensureActive(ctx, tx, input.id, principal);
    ctx.compactions?.switched?.(tx, session.id);
    ctx.log.append(tx, session.id, {
      type: 'model.switched',
      principal,
      payload: {
        from: { modelId: from, runtime: 'native' },
        to: { modelId: input.modelId, runtime: 'native' },
        handoff: false,
      },
    });
    appendMessage(
      ctx.log,
      tx,
      session.id,
      {
        messageId: ctx.ids.next('msg'),
        ord: nextOrd(tx, input.id),
        author: { kind: 'system' },
        blocks: [],
        notice: { kind: 'run', key: 'run.notice.model_switched', params: { model: input.modelId } },
      },
      principal,
    );
    const held = tx.conn
      .prepare(
        "select id from runs where conversation_id = ? and status = 'held' and hold_reason = 'usage-limit'",
      )
      .pluck()
      .all(input.id) as string[];
    for (const runId of held) {
      tx.conn
        .prepare('update runs set model_id = ?, provider_connection_id = ? where id = ?')
        .run(input.modelId, input.providerConnectionId, runId);
      transitions.apply(runId, 'model_switched', principal, {}, tx);
    }
    const payload = parseEventPayload('conversation.updated', {
      conversationId: input.id,
      kind: row.kind,
      changed: ['model'],
    });
    if (!payload.success) {
      throw new KodaError('core.internal', { detail: 'invalid conversation.updated payload' });
    }
    tx.afterCommit(() => ctx.bus.emit('conversation.updated', payload.data));
    return { changeSeq: ctx.touch(tx, input.id) };
  });
}
