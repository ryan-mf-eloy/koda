import type { Message } from '@/domain';
import {
  chatPhase,
  headRun,
  hiddenInputs,
  legacyEntityId,
  queuedRuns,
  toMessageView,
  type MessageEntity,
  type Transcript,
} from '@/services';
import type { Translate } from '@/services/views/agents';
import type { Attachment, ConversationChat, QueuedMessage } from './chat-types';

type Derived = Pick<
  ConversationChat,
  'messages' | 'phase' | 'activeAgentId' | 'streamingId' | 'busy' | 'run' | 'queue' | 'queuePaused'
>;

/** A stored message maps to one view for as long as its entity is the same object. */
const views = new WeakMap<MessageEntity, Message>();

function viewOf(entity: MessageEntity, translate: Translate): Message {
  const known = views.get(entity);
  if (known) return known;
  const view = toMessageView(entity, translate);
  views.set(entity, view);
  return view;
}

const textOf = (entity: MessageEntity | undefined) =>
  entity?.blocks.find((block) => block.type === 'text')?.markdown ?? '';

const isStreaming = (entity: MessageEntity) =>
  entity.author.kind === 'agent' && (entity.streaming === true || entity.status === 'streaming');

/** Rows the transcript never shows: deleted messages and the old versions a retry replaced. */
const isShown = (entity: MessageEntity) =>
  entity.status !== 'deleted' && entity.status !== 'superseded';

/**
 * What the screens read, from the stored transcript (L06 §9): the messages as views (the queued
 * ones leave the transcript for the queue list), the phase from the head run, the queue from the
 * queued runs. `agents` maps a run to the agent that answers it (a Core id), `attachments` keeps
 * what the web build attached locally.
 */
export function deriveChat(
  transcript: Transcript,
  agents: ReadonlyMap<string, string>,
  attachments: Record<string, Attachment[]>,
  translate: Translate,
): Derived {
  const hidden = hiddenInputs(transcript);
  const shown = transcript.messages.filter((entity) => isShown(entity) && !hidden.has(entity.id));
  const messages = shown.map((entity) => {
    const view = viewOf(entity, translate);
    const local = attachments[entity.id];
    return local && !view.attachments ? { ...view, attachments: local } : view;
  });
  const streaming = [...shown].reverse().find(isStreaming);
  const head = headRun(transcript);
  const queue = queuedRuns(transcript).flatMap((id): QueuedMessage[] => {
    const input = transcript.runs[id]?.inputMessageId;
    const entity = input ? transcript.messages.find((row) => row.id === input) : undefined;
    if (!entity) return [];
    return [{ id, text: textOf(entity), attachmentCount: attachments[entity.id]?.length ?? 0 }];
  });
  const phase = chatPhase(transcript);
  const author = streaming?.author;
  const coreAgent =
    (head ? agents.get(head.id) : undefined) ??
    (author?.kind === 'agent' ? author.agentId : undefined);
  return {
    messages,
    phase,
    activeAgentId: phase === 'idle' || !coreAgent ? undefined : legacyEntityId(coreAgent),
    streamingId: phase === 'idle' ? undefined : streaming?.id,
    busy: head !== undefined,
    run: head
      ? {
          id: head.id,
          state: head.state,
          ...(head.holdReason ? { holdReason: head.holdReason } : {}),
          ...(head.holdUntil ? { holdUntil: head.holdUntil } : {}),
          ...(head.errorCode ? { errorCode: head.errorCode } : {}),
        }
      : undefined,
    queue,
    queuePaused: transcript.queuePaused,
  };
}
