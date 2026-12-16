import type { Skill, SkillDetail } from '@koda/contracts/entities/skills';
import type { ContextService } from '@koda/contracts/rpc/context-service';
import type { SkillsPort } from '../agents';

export interface SkillsModule {
  service: ContextService<'skills'>;
  agents: SkillsPort;
  index(agentId: string): Skill[];
  load(agentId: string, name: string, version?: number): SkillDetail;
  readFile(agentId: string, name: string, path: string): Promise<Uint8Array>;
  materialize(
    agentId: string,
    sessionId: string,
  ): Promise<{ root: string; release(): Promise<void> }>;
}
