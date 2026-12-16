import type { MessageEntity } from '@koda/contracts/entities/message';
import type { WriteTx } from '../db';

export interface HistoryImport {
  agentId: string;
  conversation: {
    id: string;
    title: string;
    parentConversationId?: string;
    forkedFromMessageId?: string;
  };
  sessions: readonly { id: string; parentSessionId?: string }[];
  messages: readonly (MessageEntity & { sessionId: string })[];
  /** Reuse this map across a batch when one archived conversation refers to another. */
  ids: ReadonlyMap<string, string>;
  copiedBlobs: ReadonlySet<string>;
}
export interface HistoryImporter {
  importHistory(tx: WriteTx, input: HistoryImport): { conversationId: string };
}
