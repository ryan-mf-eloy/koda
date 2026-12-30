import { MessageSchema, type MessageEntity } from '@koda/contracts/entities/message';
import {
  SessionPendingItemSchema,
  type SessionStreamItem,
} from '@koda/contracts/entities/session-events';
import type { WriteTx } from '../../db';
import { blobUrl } from '@koda/contracts/entities/storage';
import { toIso } from '../../kernel';
import type { EngineCtx } from '../runs/context';
import type { PendingInput } from './ports';
import { readMirror } from './rows';

/** The most that one item names. More than that never waits: a session holds 20 runs. */
const SHOWN = 100;
const HIDDEN = 1_000;

function toMessage(input: PendingInput, conversationId: string, sessionId: string): MessageEntity {
  const { messageId, author, blocks, attachments, replyToId } = input.input;
  return MessageSchema.parse({
    id: messageId,
    conversationId,
    sessionId,
    author: { kind: author },
    createdAt: toIso(input.sentAt),
    blocks,
    ...(attachments.length
      ? {
          attachments: attachments.map(({ waveform: _peaks, ...file }) => ({
            ...file,
            url: blobUrl(file.blobId, file.mime.startsWith('image/') ? 'display-image' : undefined),
          })),
        }
      : {}),
    ...(replyToId ? { replyToId } : {}),
    status: 'complete',
    branch: 'current',
    pending: {
      state: input.state,
      hostId: input.hostId,
      runId: input.runId,
      ...(input.code ? { code: input.code } : {}),
    },
  });
}

/** The messages of a mirror that only this desktop has so far (L24b §5.25). */
export function pendingMessages(ctx: EngineCtx, sessionId: string): MessageEntity[] {
  const mirror = readMirror(ctx.db, sessionId);
  if (!mirror || !ctx.hosts) return [];
  const once = new Map(
    ctx.hosts.pendingInputs(sessionId).map((input) => [input.input.messageId, input]),
  );
  return [...once.values()]
    .slice(-SHOWN)
    .map((input) => toMessage(input, mirror.conversation_id, sessionId));
}

/** Messages that wait for their deletion there. They are out of the transcript already. */
export function hiddenMessages(ctx: EngineCtx, sessionIds: readonly string[]): string[] {
  return ctx.hosts ? sessionIds.flatMap((id) => ctx.hosts?.deleting(id) ?? []) : [];
}

export function pendingItem(
  ctx: EngineCtx,
  sessionId: string,
): Extract<SessionStreamItem, { kind: 'session.pending' }> {
  return SessionPendingItemSchema.parse({
    kind: 'session.pending',
    sessionId,
    messages: pendingMessages(ctx, sessionId),
    hidden: hiddenMessages(ctx, [sessionId]).slice(-HIDDEN),
  });
}

/** Tells the open chats what waits now, after the commit. */
export function publishPending(ctx: EngineCtx, tx: WriteTx, sessionId: string): void {
  tx.afterCommit(() => {
    const mirror = readMirror(ctx.db, sessionId);
    if (mirror && ctx.hub.needsDelivery(mirror.conversation_id))
      ctx.hub.publish(mirror.conversation_id, pendingItem(ctx, sessionId));
  });
}
