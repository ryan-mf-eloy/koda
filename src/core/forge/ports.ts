import type { ForgeStatus } from '@koda/contracts/entities/code';
import type { CodeService } from '@koda/contracts/rpc/connection-service';
import type { forgeContract } from '@koda/contracts/rpc/forge';

export type ForgeService = Pick<CodeService, keyof typeof forgeContract>;

export interface PullSource {
  branch: string;
  headSha: string;
  source: 'same-repo' | 'fork';
  /** Bitbucket may require fetching the source repository instead of a pull ref. */
  cloneUrl?: string;
}

export interface ProjectForge {
  status(repoId: string): ForgeStatus;
  cacheScope(repoId: string, worktreeId: string): string | undefined;
  pullSource(repoId: string, number: number, signal: AbortSignal): Promise<PullSource>;
  issueTitle(repoId: string, number: number, signal: AbortSignal): Promise<string>;
  refresh(repoId: string): void;
}
export interface IssueAssignment {
  repoId: string;
  number: number;
  agentId: string;
  title: string;
  url: string;
}
export interface IssueImport {
  assign(
    input: IssueAssignment,
    signal: AbortSignal,
  ): Promise<{ taskId: string; worktreeId: string }>;
}
