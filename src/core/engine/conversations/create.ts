import { CONVERSATION_LIMITS, type Conversation } from '@koda/contracts/entities/conversation';
import type { Principal } from '@koda/contracts/principal';
import { KodaError } from '../../kernel';
import type { WriteTx } from '../../db';
import type { CreateConversationInput, DirectoryAgent } from '../ports';
import type { ConversationsContext } from './context';
import { CONVERSATION_COLUMNS, toConversation, type ConversationRow } from './rows';

/**
 * Creating conversations (L06 §3.2, §5.10). A `dm` has exactly one member, its agent, and is
 * titled with the agent's name (`title_source = 'derived'`) unless a title is given. An agent has
 * at most one live DM: creating a second returns the existing one (the same as `openDm`), so the
 * sidebar never shows two DMs with one agent.
 */

const VISIBLE_DM = `select ${CONVERSATION_COLUMNS} from conversations
  where kind = 'dm' and lead_agent_id = ? and deleted_at is null and hidden = 0
  order by created_at limit 1`;

function agentOrFail(ctx: ConversationsContext, agentId: string): DirectoryAgent {
  const agent = ctx.directory.get(agentId);
  if (!agent) throw new KodaError('agent.not_found', { params: { id: agentId } });
  return agent;
}

function insertRow(
  ctx: ConversationsContext,
  tx: WriteTx,
  input: CreateConversationInput & { leadAgentId: string | null; title: string },
  titleSource: 'user' | 'derived',
  principal: Principal,
): Conversation {
  const id = ctx.ids.next('cnv');
  const now = ctx.clock.now();
  tx.conn
    .prepare(
      `insert into conversations (id, kind, title, title_source, lead_agent_id, origin,
         parent_conversation_id, hidden, permission_mode, created_at, updated_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.kind,
      input.title,
      titleSource,
      input.leadAgentId,
      input.origin ?? 'user',
      input.parentConversationId ?? null,
      input.hidden ? 1 : 0,
      input.permissionMode ?? null,
      now,
      now,
    );
  const row = tx.conn
    .prepare(`select ${CONVERSATION_COLUMNS} from conversations where id = ?`)
    .get(id) as ConversationRow;
  ctx.record(tx, 'conversation.created', row, principal);
  ctx.touch(tx, id);
  return toConversation(row);
}

/** The agent's visible DM, created when it has none. */
export function openDm(
  ctx: ConversationsContext,
  agentId: string,
  tx: WriteTx | undefined,
  options: { title?: string; principal?: Principal } = {},
): { conversation: Conversation; created: boolean } {
  return ctx.inTx(tx, (inner) => {
    const agent = agentOrFail(ctx, agentId);
    const existing = inner.conn.prepare(VISIBLE_DM).get(agent.id) as ConversationRow | undefined;
    if (existing) return { conversation: toConversation(existing), created: false };
    const title = options.title ?? agent.name.slice(0, CONVERSATION_LIMITS.titleMax);
    const conversation = insertRow(
      ctx,
      inner,
      { kind: 'dm', agentIds: [agent.id], leadAgentId: agent.id, title },
      options.title === undefined ? 'derived' : 'user',
      options.principal ?? 'system',
    );
    return { conversation, created: true };
  });
}

/**
 * The internal `Conversations.create` (L06 §3.2). M1 stores one member, the lead
 * (`conversation_members` is L19's, M7), so `agentIds` must be exactly the lead. Channels and
 * sessions need a title from their caller: the "New session" default and the auto title are M3/M7
 * behaviour (L06 §5.10), and the Core stores no prose (L00 §4.5).
 */
export function createConversation(
  ctx: ConversationsContext,
  input: CreateConversationInput,
  tx: WriteTx | undefined,
  principal: Principal = 'system',
): Conversation {
  const lead = input.leadAgentId ?? input.agentIds[0];
  if (lead === undefined || !input.agentIds.includes(lead)) {
    throw new KodaError('rpc.invalid_input', { detail: 'leadAgentId' });
  }
  if (input.agentIds.length !== 1) {
    throw new KodaError('rpc.invalid_input', { detail: 'agentIds' });
  }
  if (input.kind === 'dm') {
    if (input.origin === undefined && !input.hidden && input.permissionMode === undefined) {
      const options = input.title === undefined ? { principal } : { title: input.title, principal };
      return openDm(ctx, lead, tx, options).conversation;
    }
  }
  return ctx.inTx(tx, (inner) => {
    const agent = agentOrFail(ctx, lead);
    if (input.kind !== 'dm' && input.title === undefined) {
      throw new KodaError('rpc.invalid_input', { detail: 'title' });
    }
    const title = input.title ?? agent.name.slice(0, CONVERSATION_LIMITS.titleMax);
    return insertRow(
      ctx,
      inner,
      { ...input, leadAgentId: lead, title },
      input.title === undefined ? 'derived' : 'user',
      principal,
    );
  });
}
