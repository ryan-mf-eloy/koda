import type { MemoryEntry } from '@koda/contracts/entities/memory';
import type { ContextService } from '@koda/contracts/rpc/context-service';
import type { WriteTx } from '../db';
export type * from './embedding-ports';

export interface MemoryRecall {
  pins(agentId: string): MemoryEntry[];
  recall(
    agentId: string,
    query: string,
    limit: number,
    signal?: AbortSignal,
  ): Promise<MemoryEntry[]>;
}
export interface MemoryModule extends MemoryRecall {
  service: ContextService<'memory'>;
  deleteForAgent(tx: WriteTx, agentId: string): void;
}
