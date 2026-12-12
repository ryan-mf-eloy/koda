import type { Db } from '../../db';
import { previewOf } from './text';
import { blocksOf } from './conversation-projection';

/**
 * L06 §5.19 / L25 §2.1 message documents: the joined text blocks (never tool output), the
 * conversation as parent, `hidden` from the conversation. A deleted, superseded or purged message
 * has none. Shaped as L25's `SearchDocument`; the search module registers it once `message` is
 * one of its kinds (a search-module change, reported by package S).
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
    `select m.text, m.blocks, m.conversation_id, m.updated_at, c.hidden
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
  return {
    kind: 'message' as const,
    topic: 'conversations',
    document(entityId: string): MessageSearchDocument | null {
      const found = row.get(entityId) as
        | {
            text: string;
            blocks: string;
            conversation_id: string;
            updated_at: number;
            hidden: number;
          }
        | undefined;
      if (!found || found.text.length === 0) return null;
      return {
        title: previewOf(blocksOf(found.blocks)),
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
