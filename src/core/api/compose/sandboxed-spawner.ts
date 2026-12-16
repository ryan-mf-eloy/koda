import type { EgressProxy } from '../../egress-proxy';
import type { GuardrailsPolicy } from '../../guardrails';
import { KodaError, type Logger } from '../../kernel';
import { cacheEnv, type SandboxProfile } from '../../sandbox';
import type { StreamingProcess, StreamingSpawner } from '../../workspace';
import type { Late } from './late';
import type { Kernel } from './types';

/**
 * What a run's sandboxed commands are confined to (L09 §5.9, §5.10), given by whoever builds the
 * run's scope (the runner, N): the same roots its workspace guard uses.
 */
export interface SandboxScope {
  runId: string;
  agentId: string;
  /** Realpaths readable by the run (§5.9 table). */
  readRoots: readonly string[];
  /** Realpaths writable by the run (their gitdirs and instruction files stay unwritable). */
  writeRoots: readonly string[];
  /** The run temp dir (L02 §5.1): the child `TMPDIR`, readable and writable. */
  runTempDir: string;
  /** `<run temp root>/cache/<wtr>`: the per-worktree overlay caches; `null` = none. */
  cacheDir: string | null;
  /** Step 17: the call carried an approved `persistent_instructions` reason (one call only). */
  instructionWrites?: (stepId: string | null) => boolean;
}

/**
 * P2 (L08 §5.5, AC 24; L09 §5.15): the session of a run whose sandboxed command reached the
 * network through the egress proxy is tainted, once the command has ended.
 */
export interface ShellNetworkTaint {
  connected(runId: string): void;
}

/** What the egress proxy saw for one sandboxed command (`blocked_hosts`, shell taint). */
export interface CommandEgress {
  connected(): boolean;
  blockedHosts(): readonly string[];
}

export type SandboxedProcess = StreamingProcess & { readonly egress: CommandEgress | null };

export interface SandboxedSpawner extends StreamingSpawner {
  spawn(request: Parameters<StreamingSpawner['spawn']>[0]): Promise<SandboxedProcess>;
}

export interface SandboxedSpawnDeps {
  egress: Pick<EgressProxy, 'open'>;
  taint: ShellNetworkTaint;
  /** `guardrails.sandboxReadExtra`, absolute. */
  readExtra: () => readonly string[];
  /** The realpaths of the gitdirs of the write roots (`gitDirsOf`). */
  gitDirs: (writeRoots: readonly string[]) => readonly string[];
  logger: Logger;
}

/**
 * The spawner of one run's scope (L09 §5.10, §5.11; M3 P2). An unconfined request passes through.
 * A sandboxed one gets its own egress listener (a fresh token, attributed to the run, the agent
 * and the step), the profile built from the scope, and the overlay cache variables. When the
 * command exits its listener is closed and, if the proxy made a connection for it, the run's
 * session is tainted before `exited` resolves (the tool reads its result after that). A background
 * job's group is reported live through `egress.connected()` for its `job_output` pages. A failure anywhere refuses the command, never runs it
 * unconfined (the spawner and the sandbox fail closed).
 */
export function sandboxedSpawnerOf(
  base: StreamingSpawner,
  deps: SandboxedSpawnDeps,
  scope: SandboxScope,
): SandboxedSpawner {
  return {
    async spawn(request) {
      if (!request.sandboxed) return { ...(await base.spawn(request)), egress: null };
      if (request.runId !== scope.runId) {
        throw new KodaError('core.internal', { detail: 'sandboxed spawn outside its run scope' });
      }
      const listener = await deps.egress.open({
        runId: scope.runId,
        agentId: scope.agentId,
        ...(request.stepId === null ? {} : { stepId: request.stepId }),
      });
      const profile: SandboxProfile = {
        readRoots: scope.readRoots,
        writeRoots: scope.writeRoots,
        proxyPort: listener.port,
        proxyUrl: listener.proxyUrl,
        runTempDir: scope.runTempDir,
        cacheDir: scope.cacheDir,
        gitDirs: deps.gitDirs(scope.writeRoots),
        allowInstructionWrites: scope.instructionWrites?.(request.stepId) ?? false,
        readExtra: deps.readExtra(),
      };
      const env = { ...request.env, ...(scope.cacheDir ? cacheEnv(scope.cacheDir) : {}) };
      let proc: StreamingProcess;
      try {
        proc = await base.spawn({ ...request, env, profile });
      } catch (error) {
        await listener.close();
        throw error;
      }
      const exited = proc.exited
        .finally(() => listener.close())
        .then((result) => {
          // L09 §5.15: the result is the taint source, so the session is tainted when the command
          // ends and before its result is read; the command is never restricted by its own
          // connections (a tainted run gets only fetch-only hosts, §5.11).
          if (listener.connected()) {
            try {
              deps.taint.connected(scope.runId);
            } catch (error) {
              deps.logger.warn('sandbox.taint_failed', {
                error: error instanceof Error ? error.name : 'unknown',
              });
              throw error;
            }
          }
          deps.logger.debug('sandbox.command_exited', {
            processId: proc.processId,
            connected: listener.connected(),
            blocked: listener.blockedHosts().length,
          });
          return result;
        });
      return {
        ...proc,
        exited,
        egress: {
          connected: () => listener.connected(),
          blockedHosts: () => listener.blockedHosts(),
        },
      };
    },
  };
}

/** `guardrails.sandboxReadExtra` (L09 §5.10): absolute paths, `~` expanded; anything else dropped. */
export function readExtraOf(value: unknown, home: string): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (typeof entry !== 'string') return [];
    const path =
      entry === '~' ? home : entry.startsWith('~/') ? `${home}/${entry.slice(2)}` : entry;
    return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) ? [path] : [];
  });
}

/**
 * G's taint store as the sandbox's egress listeners report a connection (L08 §5.5 "shell" row,
 * AC 24): the run's session becomes `tainted` (source `shell`) in its own write, at once.
 */
export function shellTaintOf(
  k: Pick<Kernel, 'db'>,
  policy: Late<GuardrailsPolicy>,
): ShellNetworkTaint {
  const sessionOf = k.db.conn.prepare('select session_id from runs where id = ?').pluck();
  return {
    connected(runId) {
      const sessionId = sessionOf.get(runId) as string | undefined;
      if (sessionId === undefined) return;
      k.db.write((tx) => policy.get().taint.raise(sessionId, 'tainted', 'shell', tx));
    },
  };
}
