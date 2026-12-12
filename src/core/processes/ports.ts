import type { ProcessOwner } from '@koda/contracts/entities/session';

/**
 * Ports of the processes module (L06 §2.6, L08 §5.10): every child the Core spawns. Frozen at
 * the M3 contract freeze as names and the methods below; P adds methods but does not rename or
 * remove what other packages consume.
 */

// ---------------------------------------------------------------------------------------------
// Offered

export interface SpawnRequest {
  owner: ProcessOwner;
  runId: string | null;
  stepId: string | null;
  command: string;
  args: readonly string[];
  cwd: string;
  /** Allow-listed environment only (secrets `ChildEnv`); never the Core's own env. */
  env: Readonly<Record<string, string>>;
  sandboxed: boolean;
}

export interface SpawnedProcess {
  processId: string;
  pid: number;
  /** Kills the whole process group (POSIX) or Job Object (Windows). */
  kill(signal?: 'SIGTERM' | 'SIGKILL'): void;
  readonly exited: Promise<{ exitCode: number | null; signal: string | null }>;
}

export interface ProcessSpawner {
  spawn(request: SpawnRequest): Promise<SpawnedProcess>;
}

/** V's boot reaping (L06 §6.1): the rows a previous boot left open. */
export interface ProcessRegistry {
  liveFromOtherBoots(
    bootId: string,
  ): readonly { id: string; pid: number; pgid: number | null; procStartTime: number | null }[];
  markEnded(id: string, exitCode: number | null): void;
}
