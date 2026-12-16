import type { ContextService } from '@koda/contracts/rpc/context-service';
import type { WriteTx } from '../db';

export type EmbeddingService = Pick<
  ContextService<'memory'>,
  'embeddingStatus' | 'setEmbeddingModel' | 'acceptModelDownload' | 'resumeEmbedding'
>;
export type Corpus = 'memory' | 'knowledge';
export interface Retrieval {
  corpus: Corpus;
  agentId: string;
  query: string;
  mode: 'auto' | 'search';
  limit: number;
  includeWorkspace?: boolean;
  itemIds?: readonly string[];
  signal?: AbortSignal;
}

export interface Match {
  seq: number;
  score: number;
  lexicalRank: number | null;
  vectorRank: number | null;
  cosine: number | null;
}

export interface Embeddings {
  service: EmbeddingService;
  acceptOcrDownload: ContextService<'knowledge'>['acceptOcrDownload'];
  retrieve(input: Retrieval): Promise<Match[]>;
  /** Mark rows for the active index and any replacement in the same owner transaction. */
  changed(tx: WriteTx, corpus: Corpus, seqs: readonly number[]): void;
  remove(tx: WriteTx, corpus: Corpus, seqs: readonly number[]): void;
  ocr(image: Uint8Array, signal?: AbortSignal): Promise<string>;
  start(): Promise<void>;
  close(): Promise<void>;
}
