import * as z from 'zod';
import { UploadFlagsSchema } from '@koda/contracts/entities/uploads';
import type { PreparedHistory } from '../engine';
import { KodaError, toIso } from '../kernel';
import type { AgentArchiveSource, ArchiveFile } from '../storage';
import { invalid } from './package-format';
import { hasTable } from './package-source';
import type { TransferContext } from './transfer-ports';

type Conn = AgentArchiveSource['conn'];

function cleanNulls(row: unknown) {
  return Object.fromEntries(
    Object.entries(row as Record<string, unknown>).filter(([, v]) => v !== null),
  );
}

function readFiles(conn: Conn) {
  if (!hasTable(conn, 'message_attachments')) return () => [];
  const select = conn.prepare(`select name,blob_id blobId,mime,size_bytes sizeBytes,width,height,
 duration_ms durationMs,page_count pageCount,flags from message_attachments where message_id=? order by ord limit 11`);
  return (id: string) =>
    select.all(id).map((value) => {
      const { flags, ...row } = cleanNulls(value);
      const parsed = UploadFlagsSchema.strip().safeParse(JSON.parse(String(flags)));
      if (!parsed.success) invalid();
      return { ...row, flags: parsed.data };
    });
}
const row = z.object({
  id: z.string(),
  sessionId: z.string(),
  ord: z.int(),
  kind: z.enum(['user', 'agent', 'system']),
  sender: z.string().nullable(),
  blocks: z.string(),
  replyToId: z.string().nullable(),
  created: z.int(),
});

function messages(conn: Conn, conversationId: string, agentId: string) {
  if (!hasTable(conn, 'messages')) return [];
  const attachments = readFiles(conn);
  const records =
    conn.prepare(`select id,session_id sessionId,ord,author_kind kind,author_agent_id sender,
   blocks,reply_to_id replyToId,created_at created from messages
   where conversation_id=? and branch='current' and status not in ('deleted','superseded') order by ord`);
  const messages = [];
  for (const raw of records.iterate(conversationId)) {
    const parsed = row.safeParse(raw);
    if (!parsed.success) invalid();
    const { id, sessionId, ord, kind, sender, blocks, replyToId, created } = parsed.data;
    const author = kind === 'agent' ? { kind, agentId: sender ?? agentId } : { kind };
    messages.push({
      id,
      conversationId,
      sessionId,
      ord,
      author,
      createdAt: toIso(created),
      blocks: JSON.parse(blocks) as unknown,
      attachments: attachments(id),
      ...(replyToId ? { replyToId } : {}),
    });
  }
  return messages;
}

function conversation(
  t: TransferContext,
  conn: Conn,
  id: string,
  agentId: string,
  source: unknown,
) {
  const sessions = hasTable(conn, 'sessions')
    ? conn
        .prepare(
          'select id,parent_session_id parentSessionId from sessions where conversation_id=? order by created_at,rowid',
        )
        .all(id)
        .map(cleanNulls)
    : [];
  const payload = {
    conversation: cleanNulls(source),
    sessions,
    messages: messages(conn, id, agentId),
  };
  let redacted = false;
  const safe = JSON.stringify(payload, (_, value: unknown) => {
    if (typeof value !== 'string') return value;
    const clean = t.redact(value);
    if (clean !== value) redacted = true;
    return clean;
  });
  const lookup = conn.prepare(
    'select 1 from blob_refs where owner_kind=? and owner_id=? and blob_id=?',
  );
  return {
    history: t.history.prepareHistory(
      JSON.parse(safe),
      (kind, owner, blob) => !!lookup.get(kind, owner, blob),
    ),
    redacted,
  };
}

export function collectHistory(t: TransferContext, agentId: string, archive?: AgentArchiveSource) {
  const entries: ArchiveFile[] = [],
    digests = new Set<string>();
  let redacted = false,
    bytes = 0;
  if (archive?.include.conversations) {
    const { conn } = archive;
    const rows = conn
      .prepare(
        `select id,title,parent_conversation_id parentConversationId,forked_from_message_id forkedFromMessageId
     from conversations where deleted_at is null and lead_agent_id=? order by created_at,id limit 501`,
      )
      .all(agentId);
    if (rows.length > t.archives.AGENT_ARCHIVE_LIMITS.maxFiles)
      throw new KodaError('import.too_large');
    for (const [i, source] of rows.entries()) {
      const id = (source as { id: string }).id;
      const item = conversation(t, conn, id, agentId, source);
      const data = Buffer.from(JSON.stringify(item.history));
      for (const digest of item.history.blobIds) digests.add(digest);
      entries.push({ name: 'conversations/' + i + '.json', bytes: data, mode: 0o100600 });
      redacted ||= item.redacted;
      bytes += data.length;
    }
    for (const id of digests) bytes += archive.blob(id).size;
    if (bytes > archive.maxBytes) throw new KodaError('import.too_large');
  }
  return { entries, digests, bytes, redacted };
}

/** Only the engine accepts these records. Folder and ZIP manifest fields cannot supply history. */
export function parseHistory(t: TransferContext, bytes: Buffer): PreparedHistory {
  return t.history.prepareHistory(JSON.parse(bytes.toString('utf8')));
}
