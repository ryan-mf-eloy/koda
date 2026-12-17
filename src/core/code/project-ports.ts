import type {
  GitOid,
  GitProfileView,
  TrustPreview,
  WorktreeView,
} from '@koda/contracts/entities/code';
import type { CodeService } from '@koda/contracts/rpc/connection-service';
import type { forgeContract } from '@koda/contracts/rpc/forge';
import type { terminalContract } from '@koda/contracts/rpc/terminals';

export type ProjectService = Omit<
  CodeService,
  keyof typeof forgeContract | keyof typeof terminalContract
>;
export type ObjectFormat = 'sha1' | 'sha256';
export interface WorkingCopy {
  repoId: string;
  worktreeId: string;
  root: string;
  mainRoot: string;
  format: ObjectFormat;
  hostId: string | null;
}

export interface GitEndpoint {
  host: string;
  port: number;
  protocol: 'ssh' | 'https';
  digest: string;
}

export type GitInvocation = {
  /** Only the agent executor attaches its reviewed destination and current policy check. */
  agent?: {
    runId: string;
    stepId: string;
    execute: boolean;
    target?: GitEndpoint;
    check(): void;
    dispatched?(): void;
  };
  cwd: string;
  signal: AbortSignal;
  /** Core-built arguments starting at the subcommand. No shell, environment or user options. */
  argv: readonly [string, ...string[]];
  stdin?: Uint8Array;
  timeoutMs?: number;
  maxBytes?: number;
  acceptExit?: readonly number[];
  /** Private temporary index owned by the checkpoint operation. */
  indexFile?: string;
  identity?: GitProfileView;
  transfer?: {
    repoId?: string;
    accountId?: string;
    remote: string;
    direction: 'fetch' | 'push' | 'clone';
  };
  /** The approved digest, obtained from the signed folder decision. Never an RPC field. */
  trustedHash?: string;
  /** Only an explicitly approved execute-class commit may invoke repository hooks. */
  runHooks?: boolean;
};

export interface ProjectGit {
  endpoint?(
    input: Pick<GitInvocation, 'cwd' | 'signal'> & {
      trustedHash: string;
      transfer: NonNullable<GitInvocation['transfer']>;
    },
  ): Promise<GitEndpoint>;
  run(input: GitInvocation): Promise<{ stdout: Buffer; exitCode: number }>;
  inspect(
    cwd: string,
    signal: AbortSignal,
  ): Promise<
    Pick<TrustPreview, 'gitConfigHash' | 'entries'> & {
      remoteHosts?: string[];
      programs?: { commitHooks: boolean; mergeDriver: boolean };
    }
  >;
  validate(value: string, kind: 'branch' | 'ref' | 'remote' | 'path' | 'url'): void;
  oid(value: string, format: ObjectFormat): GitOid;
}

export interface GitCheckpoint {
  ref: string;
  treeSha: GitOid;
  skipped: { path: string; size: number }[];
}
export interface GitCheckpoints {
  createCheckpoint(
    worktreeId: string,
    input: {
      sessionId: string;
      label: 'run-start' | 'run-end';
      deadlineMs?: number;
      signal?: AbortSignal;
    },
  ): Promise<GitCheckpoint>;
  changedPaths(worktreeId: string, fromTreeSha: GitOid, toTreeSha: GitOid): Promise<string[]>;
  restoreCheckpoint(
    worktreeId: string,
    ref: string,
    input: {
      paths: readonly string[];
      endTreeSha: GitOid;
      force: boolean;
      expectedConflictDigest?: string;
    },
  ): Promise<void>;
}
export interface SessionCheckout extends WorkingCopy {
  remoteHosts: readonly string[];
  valid(): boolean;
}

export interface ProjectAccess extends GitCheckpoints {
  authorizeSession(worktreeId: string, signal: AbortSignal): Promise<SessionCheckout>;
  resolve(worktreeId: string): WorkingCopy;
  sessionTarget(worktreeId: string): WorkingCopy;
  /** Allows only the bounded setup and archive lifecycle in addition to ready trees. */
  scriptTarget(worktreeId: string): WorkingCopy;
  primary(repoId: string): WorkingCopy;
  createBranch(repoId: string, name: string, startRef: string): Promise<void>;
  forkCheckpoint(worktreeId: string, ref: string, signal: AbortSignal): Promise<WorktreeView>;
  /** Exclusive across the worktree, independent of the alternate-index lock. */
  withWriter<T>(worktreeId: string, write: () => Promise<T>): Promise<T>;
}
