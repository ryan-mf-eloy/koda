import type { MascotSpec, MessageBlock, MessageBlockType } from '@/domain';

/** Where a block is rendered: lets cards link back to their conversation and agent. */
export interface BlockContext {
  conversationId: string;
  agentId?: string;
  /** The author's mascot: live rows (running tools, active plan steps) wait with its eyes. */
  mascot?: MascotSpec;
}

export type BlockOf<T extends MessageBlockType> = Extract<MessageBlock, { type: T }>;

export type DecisionBlockData = BlockOf<'decision'>;
export type FormBlockData = BlockOf<'form'>;
