import type { Db } from '../../db';

/**
 * L06 §5.19 / L25 §2.1 message documents: the conversation title, the joined text blocks (never
 * tool output), the conversation as parent, `hidden` from the conversation. A deleted, superseded
 * or purged message has none. Shaped as L25's `SearchSource` (registered in compose, S2).
 *
 * The change feed names a message's conversation, never the message (`conversations` rows; there
 * is no `messages` collection, L01 §5.8), so the source has no topic of its own: a `conversations`
 * row re-reads, as `dependents`, the messages of that conversation changed since the last row it
 * answered: every projected change of a message moves its `last_seq` (the log's per-session seq),
 * so a mark per session kept in memory says what is new; after a restart the first row of a
 * conversation re-reads all of it. A deleted conversation's documents go with it
 * (search removes the children of a removed parent).
 */
export interface MessageSearchDocument {
  title: string;
  body: string;
  keywords: string;
  parentId: string | null;
  hidden: boolean;
  updatedAt: number;
}

export function messageSearchSource(db: Pick<Db, 'conn'>) {
  const row = db.conn.prepare(
    `select m.text, m.conversation_id, m.updated_at, c.hidden, c.title
       from messages m join conversations c on c.id = m.conversation_id
      where m.id = ? and m.status not in ('deleted', 'superseded') and c.deleted_at is null`,
  );
  const ids = db.conn
    .prepare(
      `select m.id from messages m join conversations c on c.id = m.conversation_id
        where m.status not in ('deleted', 'superseded') and c.deleted_at is null
          and m.author_kind <> 'system' order by m.id`,
    )
    .pluck();
  const changed = db.conn.prepare(
    `select m.id, m.session_id, m.last_seq from messages m
      where m.conversation_id = ? and m.author_kind <> 'system'
        and m.last_seq > coalesce((select j.value from json_each(?) j where j.key = m.session_id), 0)`,
  );
  /** Per conversation: the highest `last_seq` answered in each of its sessions. */
  const marks = new Map<string, Record<string, number>>();
  return {
    kind: 'message' as const,
    topic: null,
    dependents(topic: string, conversationId: string): string[] {
      if (topic !== 'conversations') return [];
      const mark = marks.get(conversationId) ?? {};
      const rows = changed.all(conversationId, JSON.stringify(mark)) as {
        id: string;
        session_id: string;
        last_seq: number;
      }[];
      for (const row of rows)
        mark[row.session_id] = Math.max(mark[row.session_id] ?? 0, row.last_seq);
      marks.set(conversationId, mark);
      return rows.map((row) => row.id);
    },
    document(entityId: string): MessageSearchDocument | null {
      const found = row.get(entityId) as
        | {
            text: string;
            title: string;
            conversation_id: string;
            updated_at: number;
            hidden: number;
          }
        | undefined;
      if (!found || found.text.length === 0) return null;
      return {
        title: found.title,
        body: found.text,
        keywords: '',
        parentId: found.conversation_id,
        hidden: found.hidden === 1,
        updatedAt: found.updated_at,
      };
    },
    entityIds: () => ids.all() as string[],
  };
}
