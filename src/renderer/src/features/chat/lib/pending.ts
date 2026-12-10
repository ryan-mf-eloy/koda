import type { Message, MessageBlock } from '@/domain';

export type PendingBlock = Extract<MessageBlock, { type: 'decision' } | { type: 'form' }>;

export interface PendingRequest {
  /** Stable key: message id + block index. */
  key: string;
  messageId: string;
  blockIndex: number;
  agentId?: string;
  block: PendingBlock;
}

export function isPending(block: MessageBlock): block is PendingBlock {
  if (block.type === 'decision') return block.resolvedOptionId === undefined;
  if (block.type === 'form') return !block.submitted;
  return false;
}

/** Unanswered decisions and unsubmitted forms, oldest first. Streaming messages are skipped. */
export function pendingRequests(messages: Message[]): PendingRequest[] {
  const result: PendingRequest[] = [];
  for (const message of messages) {
    if (message.streaming) continue;
    message.blocks.forEach((block, blockIndex) => {
      if (!isPending(block)) return;
      result.push({
        key: `${message.id}:${blockIndex}`,
        messageId: message.id,
        blockIndex,
        agentId: message.author.kind === 'agent' ? message.author.agentId : undefined,
        block,
      });
    });
  }
  return result;
}
