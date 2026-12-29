import type { DiffNoteView, GitProfileView, RepoView } from '@koda/contracts/entities/code';
import type { Principal } from '@koda/contracts/principal';
import type { KodaOutputs } from '@koda/contracts/rpc';
import type { ConnectionCaller } from '@koda/contracts/rpc/connection-service';
import type { Db, ChangeFeed, WriteTx, EventPublisher, SettingsRepository } from '../../db';
import type { ProjectForge } from '../../forge';
import type { Clock, IdGenerator } from '../../kernel';
import type { PathGrants } from '../../secrets';
import type { TerminalSessions } from '../../terminals';
import type { Workspace } from '../../workspace';
import type { ProjectGit } from '../ports';

export interface ProjectsDeps extends EventPublisher {
  db: Db;
  clock: Clock;
  ids: IdGenerator;
  feed: ChangeFeed;
  settings: Pick<SettingsRepository, 'get'>;
  /** A verified local observation only. Missing or expired observations require publish. */
  protectedBranch?(input: {
    repoId: string;
    worktreeId: string;
    remote: string;
    branch: string;
    signal: AbortSignal;
  }): Promise<boolean | undefined>;
  git: ProjectGit;
  workspace: Workspace;
  forge: ProjectForge;
  terminals: Pick<TerminalSessions, 'runScript'>;
  grants: Pick<PathGrants, 'redeem'>;
  trust: {
    preview(path: string): Promise<{ configFiles: string[]; configHash: string | null }>;
    current(path: string): string | undefined;
    sign<T>(
      path: string,
      digest: string,
      principal: Principal,
      write: (tx: WriteTx) => T,
      review: { configHash: string | null; prior: string | undefined },
    ): Promise<T>;
    revoke<T>(
      path: string,
      principal: Principal,
      write: (tx: WriteTx) => T,
      expectedDigest: string,
    ): Promise<T>;
  };
  allowed(realPath: string): boolean;
  redact(text: string): string;
  runTempRoot: string;
  worktreePath: string;
  createParent(path: string, recheck: () => void): Promise<void>;
  /** This computer and the hosts of the user (L24b). */
  hosts(): KodaOutputs['code']['listHosts'];
  userName(): string;
  account(
    id: string,
  ): Pick<GitProfileView, 'accountState' | 'handle' | 'integrationId' | 'provider'> | undefined;
  provider(host: string): RepoView['host'] | undefined;
  open(path: string, reveal: boolean): Promise<void>;
  sendNotes(scope: string, notes: DiffNoteView[], caller: ConnectionCaller): Promise<string>;
}
