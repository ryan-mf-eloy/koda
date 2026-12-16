import type { Artifact } from '@koda/contracts/entities/artifacts';
import type { MainCallParams, MainCallResult } from '@koda/contracts/host-bridge';
import type { ContextService } from '@koda/contracts/rpc/context-service';

export interface ArtifactWrite {
  agentId: string;
  path: string;
  runId?: string;
  conversationId?: string;
  author: 'agent' | 'external' | 'user';
}

export interface ArtifactsModule {
  service: ContextService<'artifacts'>;
  register(input: ArtifactWrite): Promise<Artifact | null>;
  scan(agentId: string): Promise<{ added: number; changed: number; missing: number }>;
  resolveFrame(
    input: MainCallParams<'artifacts.resolveFrame'>,
  ): Promise<MainCallResult<'artifacts.resolveFrame'>>;
}
