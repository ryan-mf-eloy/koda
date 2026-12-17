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
  close(): Promise<void>;
}
export type { PtyControl } from '../workspace';
import type { StreamingSpawner } from '../workspace';
export interface PtyBridge extends StreamingSpawner {
  close(): void;
}
export interface PtyPort {
  postMessage(value: unknown): void;
  on(event: 'message', listener: (event: unknown) => void): void;
  on(event: 'close', listener: () => void): void;
  start?(): void;
  close(): void;
}
