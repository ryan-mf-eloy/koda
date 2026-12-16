import type * as z from 'zod';
import type { FormKnowledgeItemSchema } from '@koda/contracts/entities/agent-form';
import type { MessageBlockEntity } from '@koda/contracts/entities/message-blocks';
import type { ContextCaller, ContextService } from '@koda/contracts/rpc/context-service';
import type { WriteTx } from '../db';

export interface KnowledgeHit {
  itemId: string;
  docId: string;
  chunk: number;
  ref: string;
  title: string;
  headingPath: string;
  text: string;
  url?: string;
}
export interface KnowledgeQuery {
  agentId: string;
  runId: string;
  query: string;
  limit: number;
  external: boolean;
  mode: 'auto' | 'search';
  itemIds?: readonly string[];
  signal?: AbortSignal;
}

export interface KnowledgeModule {
  service: ContextService<'knowledge'>;
  prepare(
    items: readonly z.infer<typeof FormKnowledgeItemSchema>[],
    caller: ContextCaller,
  ): Promise<{
    bind(tx: WriteTx, agentId: string): void;
    dispose(): Promise<void>;
  }>;
  retrieve(input: KnowledgeQuery): Promise<KnowledgeHit[]>;
  citations(runId: string, answer: string): Extract<MessageBlockEntity, { type: 'sources' }> | null;
  deleteForAgent(tx: WriteTx, agentId: string): void;
}
