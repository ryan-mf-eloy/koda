import {
  MessageSearchHitSchema,
  ReactionSchema,
  type MessageSearchHit,
} from '@koda/contracts/entities/message';
import type { Principal } from '@koda/contracts/principal';
import { principalKind } from '@koda/contracts/principal';
import { KodaError } from '../../kernel';
import type { EngineCtx } from '../runs/context';
import { authorOf, reactionsOf, requireMessage, type MessageRow } from './rows';

/**
 * Message features of L06 §5.16: reactions (one per `(message, emoji, actor)`, ≤ 20 distinct
 * emoji), deletion with the log scrub of §5.16.1, and in-conversation search (all sessions and
 * branches, newest first, 20 per page; criterion 28).
 */

export const MAX_EMOJI = 20;
export const SEARCH_PAGE = 20;
const SNIPPET_SIDE = 60;

/** The reaction actor of a principal: a person is `user`, an agent its `agt_` id. */
export function actorOf(principal: Principal): string {
  return principalKind(principal) === 'agent' ? principal.slice('agent:'.length) : 'user';
}

export function react(
  ctx: EngineCtx,
  input: { messageId: string; emoji: string; on: boolean },
  actor: string,
) {
  return ctx.db.write((tx) => {
    const row = requireMessage(tx, input.messageId);
    if (row.status === 'deleted') {
      throw new KodaError('message.not_found', { params: { id: input.messageId } });
    }
    const exists =
      tx.conn
        .prepare('select 1 from message_reactions where message_id = ? and emoji = ? and actor = ?')
        .get(input.messageId, input.emoji, actor) !== undefined;
    if (exists !== input.on) {
      if (input.on) {
        const distinct = tx.conn
          .prepare(
            `select count(distinct emoji) from message_reactions
              where message_id = ? and emoji <> ?`,
          )
          .pluck()
          .get(input.messageId, input.emoji) as number;
        if (distinct >= MAX_EMOJI) {
          throw new KodaError('rpc.invalid_input', { params: { field: 'emoji', max: MAX_EMOJI } });
        }
      }
      ctx.log.append(tx, row.session_id, {
        type: 'reaction.set',
        principal: actor === 'user' ? 'local-desktop' : `agent:${actor}`,
        messageId: input.messageId,
        payload: { messageId: input.messageId, emoji: input.emoji, actor, on: input.on },
      });
    }
    const value = (reactionsOf(tx, [input.messageId]).get(input.messageId) ?? []).map((r) =>
      ReactionSchema.parse(r),
    );
    return { value, changeSeq: ctx.touch(tx, row.conversation_id) };
  });
}

/** §5.16.1: scrub the log, release refs, append `message.deleted`; a queued run of it is cancelled. */
export function deleteMessage(
  ctx: EngineCtx,
  messageId: string,
  principal: Principal,
  cancelQueuedRun: (
    runId: string,
    tx: Parameters<Parameters<EngineCtx['db']['write']>[0]>[0],
  ) => void,
) {
  return ctx.db.write((tx) => {
    const row = requireMessage(tx, messageId);
    if (row.status === 'streaming' || row.author_kind === 'system' || row.status === 'deleted') {
      throw new KodaError('message.not_deletable', { params: { id: messageId } });
    }
    if (row.author_kind === 'user') {
      const queued = tx.conn
        .prepare("select id from runs where input_message_id = ? and status = 'queued'")
        .pluck()
        .all(messageId) as string[];
      for (const runId of queued) cancelQueuedRun(runId, tx);
    }
    ctx.log.scrubMessage(tx, messageId);
    tx.conn
      .prepare("delete from blob_refs where owner_kind = 'message' and owner_id = ?")
      .run(messageId);
    ctx.log.append(tx, row.session_id, {
      type: 'message.deleted',
      principal,
      messageId,
      payload: { messageId },
    });
    ctx.record(
      tx,
      'message.deleted',
      { messageId, conversationId: row.conversation_id },
      principal,
      { kind: 'message', id: messageId },
    );
    tx.conn.prepare('update conversations set rev = rev + 1 where id = ?').run(row.conversation_id);
    return { value: { ok: true as const }, changeSeq: ctx.touch(tx, row.conversation_id) };
  });
}

function snippetOf(text: string, needle: string): { snippet: string; ranges: [number, number][] } {
  const lower = text.toLowerCase();
  const at = lower.indexOf(needle);
  const start = Math.max(0, at - SNIPPET_SIDE);
  const end = Math.min(text.length, at + needle.length + SNIPPET_SIDE);
  const snippet = text.slice(start, end);
  const ranges: [number, number][] = [];
  const low = snippet.toLowerCase();
  for (let i = low.indexOf(needle); i >= 0 && ranges.length < 32; i = low.indexOf(needle, i + 1)) {
    ranges.push([i, i + needle.length]);
  }
  return { snippet, ranges };
}

/**
 * `messages.search`: case-insensitive match on the projected `text` (tool output is never in it).
 * The FTS index of L25 serves it once messages are a search kind (report: search module change);
 * until then this scan of one conversation is the same contract.
 */
export function searchMessages(
  ctx: EngineCtx,
  input: { conversationId: string; q: string; cursor?: string | undefined },
): { items: MessageSearchHit[]; nextCursor: string | null } {
  const exists = ctx.db.conn
    .prepare('select 1 from conversations where id = ? and deleted_at is null')
    .get(input.conversationId);
  if (!exists)
    throw new KodaError('conversation.not_found', { params: { id: input.conversationId } });
  const before = input.cursor === undefined ? Number.MAX_SAFE_INTEGER : Number(input.cursor);
  if (!Number.isInteger(before) || before < 0) {
    throw new KodaError('rpc.invalid_input', { params: { field: 'cursor' } });
  }
  const needle = input.q.toLowerCase();
  const rows = ctx.db.conn
    .prepare(
      `select * from messages
        where conversation_id = ? and ord < ? and status <> 'deleted'
          and instr(lower(text), ?) > 0
        order by ord desc limit ?`,
    )
    .all(input.conversationId, before, needle, SEARCH_PAGE + 1) as MessageRow[];
  const page = rows.slice(0, SEARCH_PAGE);
  const last = page.at(-1);
  return {
    items: page.map((row) =>
      MessageSearchHitSchema.parse({
        messageId: row.id,
        ord: row.ord,
        author: authorOf(row),
        ...snippetOf(row.text, needle),
      }),
    ),
    nextCursor: rows.length > SEARCH_PAGE && last ? String(last.ord) : null,
  };
}
