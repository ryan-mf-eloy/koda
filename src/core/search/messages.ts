import { Buffer } from 'node:buffer';
import * as z from 'zod';
import {
  MESSAGE_MATCH_MAX,
  type MessageMatch as DatedMatch,
} from '@koda/contracts/entities/search';
import type { Db } from '../db';
import { KodaError, toIso } from '../kernel';
import type { MessageMatch, MessagePage, MessagePageInput } from './ports';
import { ofKind, prefixQuery } from './query-text';
import { snippetOf } from './snippet';

/**
 * `messages.search` over the index (L06 §3.1, L25 §5.1 rule 4): the message documents of one
 * conversation whose body has every query token as a word prefix, best bm25 first. The search
 * is within a conversation the caller already resolved, so the conversation's `hidden` does not
 * apply here (it does in `search.query`). Tool output is never indexed (L06 §5.19), so it never
 * matches.
 */

export function messageMatches(
  db: Pick<Db, 'conn'>,
  conversationId: string,
  q: string,
  limit: number,
): MessageMatch[] {
  const match = prefixQuery(q, ['body']);
  if (!match) return [];
  const rows = db.conn
    .prepare(
      `select d.entity_id, d.body from search_fts f
         join search_docs d on d.rowid = f.rowid
        where f.search_fts match ? and d.kind = 'message' and d.parent_id = ?
        order by bm25(f.search_fts, 10.0, 1.0, 4.0, 0.0) limit ?`,
    )
    .all(ofKind('message', match), conversationId, limit) as { entity_id: string; body: string }[];
  return rows.map((row) => ({ messageId: row.entity_id, ...snippetOf(row.body, q) }));
}

const LIMIT_DEFAULT = 50;
const CursorSchema = z.tuple([z.number().int(), z.string()]);

function decodeCursor(text: string): [number, string] {
  try {
    const parsed = CursorSchema.safeParse(JSON.parse(Buffer.from(text, 'base64url').toString()));
    if (parsed.success) return parsed.data;
  } catch {
    // fall through
  }
  throw new KodaError('rpc.invalid_input', { detail: 'cursor' });
}

/** `search.inConversation` (L25 §3.1): the same matches, newest first and page by page. */
export function messagePage(db: Pick<Db, 'conn'>, input: MessagePageInput): MessagePage {
  const limit = Math.min(input.limit ?? LIMIT_DEFAULT, MESSAGE_MATCH_MAX);
  const match = prefixQuery(input.q, ['body']);
  if (!match) return { items: [], nextCursor: null };
  const [at, id] = input.cursor ? decodeCursor(input.cursor) : [Number.MAX_SAFE_INTEGER, ''];
  const rows = db.conn
    .prepare(
      `select d.entity_id as id, d.body, d.updated_at as at from search_fts f
         join search_docs d on d.rowid = f.rowid
        where f.search_fts match ? and d.kind = 'message' and d.parent_id = ?
          and (d.updated_at, d.entity_id) < (?, ?)
        order by d.updated_at desc, d.entity_id desc limit ?`,
    )
    .all(ofKind('message', match), input.conversationId, at, id, limit + 1) as {
    id: DatedMatch['messageId'];
    body: string;
    at: number;
  }[];
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => ({
      messageId: row.id,
      ...snippetOf(row.body, input.q),
      at: toIso(row.at),
    })),
    nextCursor:
      last && rows.length > limit
        ? Buffer.from(JSON.stringify([last.at, last.id])).toString('base64url')
        : null,
  };
}
