import type { ContextService } from '@koda/contracts/rpc/context-service';
import type { ContextSnapshot } from '@koda/contracts/entities/compaction';
import type { WriteTx } from '../db';

export interface CompactionBoundary {
  sessionId: string;
  trigger: 'auto' | 'overflow' | 'window_change';
  targetTokens: number;
  signal?: AbortSignal;
}

export interface Compactions {
  service: ContextService<'context'>;
  beforeCall(input: CompactionBoundary): Promise<void>;
  snapshot(sessionId: string): ContextSnapshot;
  inherit(tx: WriteTx, fromSessionId: string, toSessionId: string, throughSeq: number): void;
}
