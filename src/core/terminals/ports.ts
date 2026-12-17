import type { TerminalView } from '@koda/contracts/entities/terminals';
import type { CodeService } from '@koda/contracts/rpc/connection-service';
import type { terminalContract } from '@koda/contracts/rpc/terminals';

export type TerminalService = Pick<CodeService, keyof typeof terminalContract>;
export interface SignInCommand {
  argv: readonly [string, ...string[]];
  cwd: string;
  /** L03 child environment, without credentials or the parent's environment. */
  env: Readonly<Record<string, string>>;
  hostId?: string;
  prefill?: string;
}
export interface ScriptCommand {
  kind: 'setup' | 'archive';
  worktreeId: string;
  commands: readonly string[];
  signal: AbortSignal;
}
export interface TerminalSessions {
  service: TerminalService;
  spawnForSignIn(command: SignInCommand): Promise<{ id: string; exited: Promise<number | null> }>;
  runScript(command: ScriptCommand): Promise<{ id: string; exitCode: number | null }>;
  current(id: string): TerminalView | undefined;
  /** Sampled from process ownership. Null means the sampler is unavailable. */
  ports(): readonly number[] | null;
  activeCount(): number;
  listeners(): readonly DomainEvents['ports.changed'][] | null;
  onPortsChanged(fn: () => void): () => void;
  close(): Promise<void>;
}
export type { PtyControl } from '../workspace';
import type { StreamingSpawner } from '../workspace';
export interface PtyBridge extends StreamingSpawner {
  visible?(): boolean;
  close(): void;
}
export interface PtyPort {
  postMessage(value: unknown): void;
  on(event: 'message', listener: (event: unknown) => void): void;
  on(event: 'close', listener: () => void): void;
  start?(): void;
  close(): void;
}

import type {
  Clock,
  DomainBus,
  DomainEvents,
  IdGenerator,
  EventBus,
  KernelEvents,
} from '../kernel';
import type { Db, ChangeFeed, SettingsRepository } from '../db';
import type { ProjectAccess, WorkingCopy } from '../code';
import type { Blobs } from '../storage';
import type { SecretRedactor } from '../secrets';
import type { Workspace } from '../workspace';
export type TerminalProjects = Pick<ProjectAccess, 'resolve' | 'primary'> & {
  scriptTarget?(id: string): WorkingCopy;
};
export interface TerminalDeps {
  clock: Clock;
  ids: IdGenerator;
  db: Db;
  feed: ChangeFeed;
  settings: Pick<SettingsRepository, 'get'>;
  domainBus: DomainBus;
  bus: EventBus<KernelEvents>;
  blobs: Pick<Blobs, 'put' | 'resolve' | 'verify' | 'removeRef'>;
  redactor: SecretRedactor;
  env: Readonly<NodeJS.ProcessEnv>;
  home: string;
  excluded?: () => Promise<readonly number[]>;
  testEcho?: boolean;
  windowsShell?(): string;
  workspace(hostId?: string): Workspace;
  projects(): TerminalProjects;
  pty: PtyBridge;
}
