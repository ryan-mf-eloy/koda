export type * from './project-ports';
export type { CodeService } from '@koda/contracts/rpc/connection-service';
import type { Db } from '../db';
import type { Clock, IdGenerator } from '../kernel';
import type { KnowledgeGit } from '../knowledge';
import type { AgentAccounting } from '../storage';
import type { Workspace } from '../workspace';

export interface GitAuthorization {
  /** The exact DNS result checked by L03 for this transfer. */
  host: string;
  port: number;
  address: string;
  /** Only a trusted Core-owned executable connected to the account's per-call channel. */
  credential?: {
    accountId: string;
    helperPath: string;
    dispose(): void | Promise<void>;
  };
}

export interface KnowledgeGitDeps {
  workspace: Pick<Workspace, 'exec' | 'platform' | 'target'>;
  /** Absolute data directory cache root, before agents/<agentId>/repos. */
  cacheRoot: string;
  env: Readonly<Record<string, string | undefined>>;
  clock: Clock;
  ids: IdGenerator;
  db: Pick<Db, 'write'>;
  quota: Pick<AgentAccounting, 'ensureMeasured' | 'reserve' | 'reserveWorkspace' | 'applyDelta'>;
  /** Guard the canonical granted directory and its descendants against L09's denylist. */
  allowed(realPath: string): boolean;
  authorize(input: {
    url: string;
    accountId?: string;
    signal: AbortSignal;
  }): Promise<GitAuthorization>;
}

export interface RepositoryReader extends KnowledgeGit {
  /** D uses these roots to keep cache eviction away from active reads. */
  pathsHeldOpen(agentId: string): readonly string[];
}
