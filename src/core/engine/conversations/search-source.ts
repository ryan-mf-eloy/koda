import type { SearchSource } from '../../search/ports';
import type { ConversationsContext } from './context';

/**
 * L06's `SearchSource.document` for conversations (L06 §5.19, L25 §2.1): title (`#title` for a
 * channel), no body, keywords = tag and member names (in M1 the lead only), `hidden` as stored,
 * `updatedAt` = last activity. A deleted or purged conversation has no document. Message
 * documents arrive with messages (M3).
 */
export function conversationSearchSource(ctx: ConversationsContext): SearchSource {
  const ids = ctx.db.conn
    .prepare('select id from conversations where deleted_at is null order by id')
    .pluck();
  const ledBy = ctx.db.conn
    .prepare('select id from conversations where lead_agent_id = ? and deleted_at is null')
    .pluck();
  return {
    kind: 'conversation',
    topic: 'conversations',
    document(entityId) {
      const row = ctx.find(entityId);
      if (!row) return null;
      const lead = row.lead_agent_id ? ctx.directory.get(row.lead_agent_id) : undefined;
      const keywords = [row.tag, lead?.name].filter((word): word is string => !!word);
      return {
        title: row.kind === 'channel' ? `#${row.title}` : row.title,
        body: '',
        keywords: keywords.join(' '),
        parentId: null,
        hidden: row.hidden === 1,
        updatedAt: row.last_message_at ?? row.updated_at,
      };
    },
    entityIds: () => ids.all() as string[],
    // The lead's name is a keyword: an `agents` row (a rename) re-reads the conversations it leads.
    dependents: (topic, entityId) => (topic === 'agents' ? (ledBy.all(entityId) as string[]) : []),
  };
}
