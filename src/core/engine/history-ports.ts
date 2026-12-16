import type { MessageEntity } from '@koda/contracts/entities/message';
import type { PreparedHistory, OwnerCheck } from './history-data';
import type { WriteTx } from '../db';
import type { HistoryIndex, HistoryFile } from './history-index';
export type { HistoryIndex, HistoryFile } from './history-index';

export interface HistoryImport {
  agentId: string;
  conversation: {
    id: string;
    title: string;
    parentConversationId?: string | undefined;
    forkedFromMessageId?: string | undefined;
  };
  sessions: readonly { id: string; parentSessionId?: string | undefined }[];
  messages: readonly (MessageEntity & { sessionId: string; ord?: number | undefined })[];
  /** Reuse this map across a batch when one archived conversation refers to another. */
  ids: ReadonlyMap<string, string>;
  copiedBlobs: ReadonlySet<string>;
}
export interface HistoryImporter {
  importHistory(tx: WriteTx, input: HistoryImport): { conversationId: string };
}

export interface HistoryTransfer extends HistoryImporter {
  prepareHistory(raw: unknown, owns?: OwnerCheck): PreparedHistory;
  index(): HistoryIndex;
  importStaged(
    tx: WriteTx,
    agentId: string,
    index: HistoryIndex,
    files: HistoryFile,
    copiedBlobs: ReadonlySet<string>,
  ): void;
  importBatch(
    tx: WriteTx,
    agentId: string,
    histories: readonly PreparedHistory[],
    copiedBlobs: ReadonlySet<string>,
  ): void;
}
export type { PreparedHistory } from './history-data';
