import type { Conversation } from '@koda/contracts/entities/conversation';
import { PermissionModeSchema } from '@koda/contracts/entities/conversation';
import { splitModelId } from '@koda/contracts/entities/model';
import { parseEventPayload, type EventPayload } from '@koda/contracts/events';
import type { UpdateAccessRow, UpdateInput } from '@koda/contracts/rpc/conversations';
import { KodaError } from '../../kernel';
import type { CommandResult, WriteTx } from '../../db';
import type { MarkReadInput } from '../ports';
import type { ConversationsContext } from './context';
import { autoCompactToColumn, toConversation, type ConversationRow } from './rows';

type Changed = EventPayload<'conversation.updated'>['changed'][number];
export type Column = Exclude<keyof ConversationRow, 'id'>;
export type Value = string | number | null;

/**
 * `conversations.update` (L06 §3.2): each given field is written; `null` resets an override to the
 * lead agent's value. `changed` of the bus `conversation.updated` (L06 §3.4, AC 48) names the
 * groups whose stored value really changed; `tag`, `pinned` and `muted` are not in it.
 */
function plan(row: ConversationRow, input: UpdateInput) {
  const set = new Map<Column, Value>();
  const changed = new Set<Changed>();
  const put = (column: Column, value: Value, group?: Changed) => {
    if (row[column] === value) return;
    set.set(column, value);
    if (group) changed.add(group);
  };
  if (input.title !== undefined) {
    put('title', input.title, 'title');
    if (row.title !== input.title) set.set('title_source', 'user');
  }
  if (input.tag !== undefined) put('tag', input.tag);
  if (input.pinned !== undefined) put('pinned', input.pinned ? 1 : 0);
  if (input.muted !== undefined) put('muted', input.muted ? 1 : 0);
  if (input.modelId !== undefined) put('model_id', input.modelId, 'model');
  if (input.providerConnectionId !== undefined) {
    put('provider_connection_id', input.providerConnectionId, 'model');
  }
  if (input.effort !== undefined) put('effort', input.effort, 'model');
  if (input.permissionMode !== undefined) put('permission_mode', input.permissionMode, 'mode');
  if (input.autoCompact !== undefined) {
    put('auto_compact', autoCompactToColumn(input.autoCompact), 'autoCompact');
  }
  return { set, changed: [...changed] };
}

/**
 * Writes `set` on the row (with `rev + 1`), appends its feed row and, when `changed` is not empty,
 * emits `conversation.updated` after the commit. Returns the new row.
 */
export function applyChange(
  ctx: ConversationsContext,
  tx: WriteTx,
  row: ConversationRow,
  set: ReadonlyMap<Column, Value>,
  changed: readonly Changed[],
): { row: ConversationRow; changeSeq: number } {
  const columns = [...set.keys()];
  const assignments = columns.map((column) => `${column} = ?`).join(', ');
  tx.conn
    .prepare(`update conversations set ${assignments}, rev = rev + 1 where id = ?`)
    .run(...columns.map((column) => set.get(column) ?? null), row.id);
  const changeSeq = ctx.touch(tx, row.id);
  if (changed.length > 0) {
    const payload = parseEventPayload('conversation.updated', {
      conversationId: row.id,
      kind: row.kind,
      changed,
    });
    if (!payload.success) {
      throw new KodaError('core.internal', { detail: 'invalid conversation.updated payload' });
    }
    tx.afterCommit(() => ctx.bus.emit('conversation.updated', payload.data));
  }
  return { row: ctx.require(row.id), changeSeq };
}

/**
 * L06 §3 `model.unavailable`: a change of the model or its connection must name a model L04 can
 * serve now. Clearing the override (`null`) resets to the lead agent's model and is not checked.
 */
function assertModelServable(
  ctx: ConversationsContext,
  row: ConversationRow,
  set: ReadonlyMap<Column, Value>,
): void {
  if (!ctx.models || !(set.has('model_id') || set.has('provider_connection_id'))) return;
  const modelId = set.has('model_id') ? set.get('model_id') : row.model_id;
  const connection = set.has('provider_connection_id')
    ? set.get('provider_connection_id')
    : row.provider_connection_id;
  if (typeof modelId !== 'string') {
    // No model in force: a connection named alone must still be one L04 knows.
    if (typeof connection === 'string' && !ctx.models.hasConnection(connection)) {
      throw new KodaError('model.unavailable', { params: { providerConnectionId: connection } });
    }
    return;
  }
  if (!ctx.models.isAvailable(modelId, typeof connection === 'string' ? connection : null)) {
    throw new KodaError('model.unavailable', { params: { modelId } });
  }
}

export function updateConversation(
  ctx: ConversationsContext,
  input: UpdateInput,
): CommandResult<Conversation> {
  return ctx.db.write((tx) => {
    const row = ctx.require(input.id);
    const { set, changed } = plan(row, input);
    if (set.size === 0) return { value: toConversation(row), changeSeq: ctx.feed.head() };
    assertModelServable(ctx, row, set);
    set.set('updated_at', ctx.clock.now());
    const next = applyChange(ctx, tx, row, set, changed);
    return { value: toConversation(next.row), changeSeq: next.changeSeq };
  });
}

/**
 * Read markers (L06 §5.10). M1 has no messages, so the count is 0 except the `markUnread` override
 * (1, "just before the latest agent message"). `markRead` with or without `upToMessageId` clears
 * it; read markers do not move `updated_at`. An unchanged marker writes nothing.
 */
function setUnread(
  ctx: ConversationsContext,
  id: string,
  unread: number,
): CommandResult<{ unread: number }> {
  return ctx.db.write((tx) => {
    const row = ctx.require(id);
    if (row.unread_count === unread) return { value: { unread }, changeSeq: ctx.feed.head() };
    const next = applyChange(ctx, tx, row, new Map([['unread_count', unread]]), []);
    return { value: { unread: next.row.unread_count }, changeSeq: next.changeSeq };
  });
}

export function markRead(ctx: ConversationsContext, input: MarkReadInput) {
  return setUnread(ctx, input.id, 0);
}

export function markUnread(ctx: ConversationsContext, id: string) {
  return setUnread(ctx, id, 1);
}

/** The connection a model choice runs on: the explicit one, else the model id's prefix. */
function connectionOf(connectionId: string | null | undefined, modelId: string | null | undefined) {
  if (connectionId) return connectionId;
  return modelId ? (splitModelId(modelId)?.connectionId ?? null) : null;
}

/**
 * The stored row of `conversations.update`'s `accessFor` (L06 §3.2, L09 §3.2, L04 §7): the mode
 * in force (the override, else the lead agent's) and the lead agent's mode; the connection of the
 * model in force (the override, else the lead agent's) and of the lead agent's model. Undefined
 * when the conversation or its lead is unknown, which fails a mode or model change closed.
 */
export function updateAccessRow(
  ctx: ConversationsContext,
  id: string,
): UpdateAccessRow | undefined {
  const row = ctx.find(id);
  if (!row?.lead_agent_id) return undefined;
  const lead = ctx.directory.get(row.lead_agent_id);
  if (!lead) return undefined;
  const override = PermissionModeSchema.safeParse(row.permission_mode);
  const inherited = connectionOf(lead.providerId, lead.modelId);
  const own = row.model_id === null ? null : connectionOf(row.provider_connection_id, row.model_id);
  return {
    effectiveMode: override.success ? override.data : lead.permissionMode,
    inheritedMode: lead.permissionMode,
    modelConnectionId: row.model_id === null ? inherited : own,
    inheritedModelConnectionId: inherited,
  };
}
