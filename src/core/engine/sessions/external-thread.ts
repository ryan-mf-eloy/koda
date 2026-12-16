import type { Id } from '@koda/contracts/ids';
import { CONVERSATION_LIMITS } from '@koda/contracts/entities/conversation';
import type { WriteTx } from '../../db';
import { KodaError } from '../../kernel';
import type { EngineCtx } from '../runs/context';
import type { RunAgent } from '../runs/ports';
import type { ExternalDelivery } from './delivery-input';

export function refuseThread(): never {
  throw new KodaError('run.external_session_required');
}

export function requireAccount(tx: WriteTx, accountId: string, agentId?: string) {
  const active = tx.conn
    .prepare(
      `select 1 from integration_accounts a
 join integration_account_agents m on m.account_id=a.id
 where a.id=? and a.status='connected' and (? is null or m.agent_id=?)`,
    )
    .get(accountId, agentId ?? null, agentId ?? null);
  if (!active) refuseThread();
}

export function bindThread(
  ctx: EngineCtx,
  tx: WriteTx,
  input: ExternalDelivery,
  key: string,
  agent: RunAgent,
  source: 'owner' | 'external',
) {
  const origin = input.kind;
  const kind = input.kind === 'bridge' ? 'dm' : 'session';
  const row = tx.conn
    .prepare(
      `select id,origin,kind,hidden,lead_agent_id,deleted_at from conversations where external_thread_key=?`,
    )
    .get(key) as
    | {
        id: Id<'cnv'>;
        origin: string;
        kind: string;
        hidden: number;
        lead_agent_id: string | null;
        deleted_at: number | null;
      }
    | undefined;
  if (input.conversationId !== undefined && input.conversationId !== row?.id) refuseThread();
  if (row) {
    if (
      row.origin !== origin ||
      row.kind !== kind ||
      row.hidden !== 1 ||
      row.lead_agent_id !== agent.id ||
      row.deleted_at !== null
    )
      refuseThread();
    // A changed pairing cannot inherit an earlier owner's history, even after /clear.
    const prior = tx.conn
      .prepare(
        'select instruction_source,thread_key from engine_external_deliveries where conversation_id=? limit 1',
      )
      .get(row.id) as { instruction_source: string; thread_key: string } | undefined;
    if (prior?.instruction_source !== source || prior.thread_key !== key) refuseThread();
    return row.id;
  }
  const id = ctx.ids.next('cnv');
  const now = ctx.clock.now();
  tx.conn
    .prepare(
      `insert into conversations (id,kind,title,title_source,lead_agent_id,origin,hidden,external_thread_key,created_at,updated_at)
 values (?,?,?,'derived',?,?,1,?,?,?)`,
    )
    .run(
      id,
      kind,
      agent.name.slice(0, CONVERSATION_LIMITS.titleMax),
      agent.id,
      origin,
      key,
      now,
      now,
    );
  ctx.record(tx, 'conversation.created', { conversationId: id, kind }, 'system', {
    kind: 'conversation',
    id,
  });
  return id;
}
