import { isId, type Id } from '@koda/contracts/ids';
import type { WriteTx } from '../db';
import type { TaintStore } from '../guardrails';
import type { EngineCtx } from './runs/context';
import type { HistoryImport, HistoryTransfer } from './history-ports';
import { prepareHistory, invalidHistory, type PreparedHistory } from './history-data';
import { appendMessage } from './messages/append';

import { createHistoryIndex } from './history-index';

type Remap = Pick<Map<string, string>, 'get'>;
type Row = PreparedHistory['messages'][number];

function allocate(
  ctx: EngineCtx,
  histories: readonly PreparedHistory[],
  preallocated?: ReadonlyMap<string, string>,
) {
  const map = new Map(preallocated);
  const seen = new Set<string>();
  function assign(prefix: 'cnv' | 'ses' | 'msg', old: string) {
    if (seen.has(old)) invalidHistory();
    seen.add(old);
    const id = map.get(old) ?? ctx.ids.next(prefix);
    if (!isId(prefix, id) || old === id) invalidHistory();
    map.set(old, id);
  }
  for (const history of histories) {
    assign('cnv', history.conversation.id);
    for (const { id } of history.sessions) assign('ses', id);
    for (const { id } of history.messages) assign('msg', id);
  }
  return map;
}

function mapped<P extends 'cnv' | 'ses' | 'msg'>(ids: Remap, prefix: P, id: string): Id<P> {
  const value = ids.get(id);
  if (!isId(prefix, value)) invalidHistory();
  return value;
}

function insertConversation(
  ctx: EngineCtx,
  tx: WriteTx,
  ids: Remap,
  agentId: string,
  source: PreparedHistory['conversation'],
) {
  const conversationId = mapped(ids, 'cnv', source.id),
    now = ctx.clock.now();
  const fork = source.forkedFromMessageId ? ids.get(source.forkedFromMessageId) : undefined;
  tx.conn
    .prepare(
      `insert into conversations(id,kind,title,lead_agent_id,origin,status,permission_mode,
    forked_from_message_id,archived_at,created_at,updated_at)
    values(?,'session',?,?,'import','archived','ask',?,?,?,?)`,
    )
    .run(conversationId, source.title, agentId, fork ?? null, now, now, now);
  ctx.record(tx, 'conversation.created', { conversationId, kind: 'session' }, 'system', {
    kind: 'conversation',
    id: conversationId,
  });
  return conversationId;
}

function writeMessage(ctx: EngineCtx, tx: WriteTx, ids: Remap, agentId: Id<'agt'>, message: Row) {
  const messageId = mapped(ids, 'msg', message.id),
    sessionId = mapped(ids, 'ses', message.sessionId);
  const replyToId = message.replyToId ? ids.get(message.replyToId) : undefined;
  if (message.ord === undefined) invalidHistory();
  appendMessage(
    ctx.log,
    tx,
    sessionId,
    {
      messageId,
      ord: message.ord,
      copiedFromId: message.id,
      imported: true,
      author: message.author.kind === 'agent' ? { kind: 'agent', agentId } : message.author,
      blocks: message.blocks,
      ...(replyToId ? { replyToId } : {}),
    },
    'system',
  );
  if (
    message.attachments?.length ||
    message.blocks.some(
      (b) => ('blobId' in b && b.blobId) || ['cards', 'link', 'links', 'images'].includes(b.type),
    )
  ) {
    if (!ctx.attachments) invalidHistory();
    ctx.attachments.import(tx, messageId, message.attachments ?? []);
  }
}

function bySession(messages: Row[]) {
  const rows = new Map<string, Row[]>();
  for (const message of messages) {
    const group = rows.get(message.sessionId) ?? [];
    group.push(message);
    rows.set(message.sessionId, group);
  }
  return rows;
}

type Taint = Pick<TaintStore, 'raise'>;

function replay(
  ctx: EngineCtx,
  tx: WriteTx,
  ids: Remap,
  taint: Taint,
  agentId: string,
  h: {
    conversation: PreparedHistory['conversation'];
    sessions: Iterable<PreparedHistory['sessions'][number]>;
    messages(id: string): Iterable<Row>;
  },
) {
  if (!isId('agt', agentId)) invalidHistory();
  const conversationId = mapped(ids, 'cnv', h.conversation.id);
  const parent = h.conversation.parentConversationId
    ? ids.get(h.conversation.parentConversationId)
    : undefined;
  if (parent) {
    if (parent === conversationId) invalidHistory();
    tx.conn
      .prepare('update conversations set parent_conversation_id=? where id=?')
      .run(parent, conversationId);
  }
  const written = tx.conn.prepare('select 1 from sessions where id=? and conversation_id=?');
  for (const session of h.sessions) {
    const id = mapped(ids, 'ses', session.id),
      now = ctx.clock.now();
    const prior = session.parentSessionId && ids.get(session.parentSessionId);
    const parentSessionId = prior && written.get(prior, conversationId) ? prior : null;
    const seed = parentSessionId ? 'inherit' : 'empty';
    tx.conn
      .prepare(
        `insert into sessions(id,conversation_id,status,seed,parent_session_id,opened_reason,created_at,closed_at)
     values(?,?,'closed',?,?,'import',?,?)`,
      )
      .run(id, conversationId, seed, parentSessionId, now, now);
    ctx.log.append(tx, id, {
      type: 'session.opened',
      principal: 'system',
      payload: { reason: 'import', seed, ...(parentSessionId ? { parentSessionId } : {}) },
    });
    for (const message of h.messages(session.id)) writeMessage(ctx, tx, ids, agentId, message);
    ctx.log.append(tx, id, {
      type: 'session.closed',
      principal: 'system',
      payload: { reason: 'import' },
    });
    taint.raise(id, 'tainted', 'import', tx);
  }
  ctx.touch(tx, conversationId, agentId);
  return { conversationId };
}

export function createHistoryImporter(ctx: EngineCtx, taint: Taint): HistoryTransfer {
  function batch(
    tx: WriteTx,
    agentId: string,
    source: readonly unknown[],
    copiedBlobs: ReadonlySet<string>,
    preallocated?: HistoryImport['ids'],
  ) {
    const histories = source.map((raw) => prepareHistory(raw));
    for (const history of histories) {
      if (history.blobIds.some((id) => !copiedBlobs.has(id))) invalidHistory();
      // A conversation archived before its first turn must still have a closed read cursor.
      if (!history.sessions.length) history.sessions.push({ id: ctx.ids.next('ses') });
    }
    const ids = allocate(ctx, histories, preallocated);
    for (const history of histories)
      insertConversation(ctx, tx, ids, agentId, history.conversation);
    return histories.map((h) => {
      const rows = bySession(h.messages);
      return replay(ctx, tx, ids, taint, agentId, { ...h, messages: (id) => rows.get(id) ?? [] });
    });
  }
  return {
    prepareHistory,
    index: () => createHistoryIndex(ctx.ids),
    importStaged(tx, agentId, index, files, copied) {
      for (const conversation of index.conversations)
        insertConversation(ctx, tx, index, agentId, conversation);
      for (const [i, conversation] of index.conversations.entries()) {
        files(i, (read) =>
          replay(ctx, tx, index, taint, agentId, {
            conversation,
            sessions: index.sessions(conversation),
            messages: (id) => index.messages(conversation, id, read, copied),
          }),
        );
      }
    },
    importHistory(tx, input) {
      return batch(tx, input.agentId, [input], input.copiedBlobs, input.ids)[0] ?? invalidHistory();
    },
    importBatch(tx, agentId, histories, copiedBlobs) {
      batch(tx, agentId, histories, copiedBlobs);
    },
  };
}
