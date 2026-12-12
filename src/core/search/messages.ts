import type { Db } from '../db';
import type { MessageMatch } from './ports';
import { prefixQuery } from './query-text';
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
        order by bm25(f.search_fts, 10.0, 1.0, 4.0) limit ?`,
    )
    .all(match, conversationId, limit) as { entity_id: string; body: string }[];
  return rows.map((row) => ({ messageId: row.entity_id, ...snippetOf(row.body, q) }));
}
