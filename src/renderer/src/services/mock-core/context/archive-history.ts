import type { Agent } from '@koda/contracts/entities/agent';
import type { MessageEntity } from '@koda/contracts/entities/message';
import type { MockContext } from '../handlers/types';
import type { ConversationLog } from '../simulator/sessions';
import { sessionView, switchSession } from '../handlers/history';
import { newConversation } from '../seed';
import type { MockFile } from './files';

type FileCopy = MockFile & { blobId: string; mime: string };
type Line = { message: MessageEntity; files: FileCopy[] };
interface ArchiveSession {
  source: string;
  parent?: string;
  lines: Line[];
}
export interface ArchiveConversation {
  title: string;
  source: string;
  parent: string | null;
  sessions: ArchiveSession[];
}

function copyLine({ state }: MockContext, message: MessageEntity): Line {
  const files: FileCopy[] = [];
  const attachments = message.attachments?.flatMap((file) => {
    if (!file.blobId) return [];
    const bytes = state.files.blobs.get(file.blobId)?.bytes;
    if (!bytes) return [];
    files.push({ name: file.name, bytes, mime: file.mime, blobId: file.blobId });
    return [{ ...file, url: 'koda-blob://' + file.blobId }];
  });
  // Replaying a saved control, tool call or external preview could turn an
  // archived instruction back into a live action.
  const blocks = message.blocks.filter(
    (b) => b.type === 'text' || b.type === 'code' || b.type === 'diff',
  );
  return {
    message: {
      id: message.id,
      conversationId: message.conversationId,
      createdAt: message.createdAt,
      author: message.author,
      blocks,
      replyToId: message.replyToId,
      attachments,
    },
    files,
  };
}
function copySessions(ctx: MockContext, log: ConversationLog): ArchiveSession[] {
  const sessions = new Map<string, ArchiveSession>();
  for (const { id } of [...log.closed, sessionView(log)])
    sessions.set(id, { source: id, parent: log.parents.get(id), lines: [] });
  for (const { message, sessionId } of log.messages) {
    if (
      message.status === 'deleted' ||
      message.status === 'superseded' ||
      message.branch === 'rewound'
    )
      continue;
    sessions.get(sessionId)?.lines.push(copyLine(ctx, message));
  }
  return Array.from(sessions.values());
}

export function histories(ctx: MockContext, id: string): ArchiveConversation[] {
  return Array.from(ctx.state.conversations.values())
    .filter((c) => c.leadAgentId === id)
    .map((c) => ({
      source: c.id,
      parent: c.parentConversationId,
      title: c.title,
      sessions: copySessions(ctx, ctx.sim.sessions.log(c.id)),
    }));
}
function restoreLines(
  ctx: MockContext,
  log: ConversationLog,
  agentId: Agent['id'],
  sessions: ArchiveSession[],
) {
  const ids = new Map<string, MessageEntity['id']>();
  const mapped = new Map<string, ConversationLog['sessionId']>();
  for (const session of sessions) {
    if (mapped.size) switchSession(ctx, log);
    mapped.set(session.source, log.sessionId);
    const prior = session.parent && mapped.get(session.parent);
    if (prior) log.parents.set(log.sessionId, prior);
    for (const { message, files } of session.lines) {
      const author =
        message.author.kind === 'agent' ? { kind: 'agent' as const, agentId } : message.author;
      const saved = ctx.sim.sessions.addMessage(log, author, message.blocks, {
        createdAt: message.createdAt,
        replyToId: message.replyToId ? ids.get(message.replyToId) : undefined,
        attachments: message.attachments,
      });
      ids.set(message.id, saved.id);
      for (const file of files) ctx.state.files.store(file, saved.id);
    }
  }
}

export function restoreHistory(
  ctx: MockContext,
  agentId: Agent['id'],
  archives: ArchiveConversation[],
) {
  const mapped = new Map<string, ReturnType<typeof newConversation>['id']>();
  for (const archive of archives) {
    const id = ctx.kernel.newId('cnv'),
      at = ctx.kernel.iso();
    mapped.set(archive.source, id);
    const conversation = newConversation(id, at, {
      kind: 'session',
      origin: 'import',
      status: 'archived',
      archivedAt: at,
      permissionMode: 'ask',
      parentConversationId: archive.parent ? (mapped.get(archive.parent) ?? null) : null,
      title: archive.title,
      leadAgentId: agentId,
      agentIds: [agentId],
    });
    ctx.state.putConversation(conversation, true);
    const log = ctx.sim.sessions.log(id);
    restoreLines(ctx, log, agentId, archive.sessions);
    const last = log.messages.at(-1)?.message;
    if (last)
      ctx.state.putConversation({
        ...conversation,
        lastMessageId: last.id,
        lastMessageAt: last.createdAt,
      });
  }
}
