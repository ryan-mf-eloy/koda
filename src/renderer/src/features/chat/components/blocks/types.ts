import type { MessageBlock, MessageBlockType } from '@/domain';

/** Where a block is rendered: lets cards link back to their conversation and agent. */
export interface BlockContext {
  conversationId: string;
  agentId?: string;
}

export type BlockOf<T extends MessageBlockType> = Extract<MessageBlock, { type: T }>;

export type DecisionBlockData = BlockOf<'decision'>;
export type FormBlockData = BlockOf<'form'>;
