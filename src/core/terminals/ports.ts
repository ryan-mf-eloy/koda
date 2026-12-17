import type { TerminalSize, TerminalView } from '@koda/contracts/entities/terminals';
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
export interface PtyControl {
  resize(size: TerminalSize): void;
  pause(): void;
  resume(): void;
  snapshot(lines?: number): Promise<{ seq: number; data: string }>;
}
