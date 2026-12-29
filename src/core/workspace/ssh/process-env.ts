import { BASE_ENV, PLATFORM_ENV } from '@koda/contracts/security/child-env';
import type { ProcessOwner } from '@koda/contracts/entities/session';
import { KodaError, type Clock } from '../../kernel';
import type { HostDriver, HostIdentity } from '../../hosts';
import type { ProcessHandle, SpawnOpts } from '../ports';

/** What the processes of a host need from the rest of the Core (L24b §5.6). */

/** One process of a host in the table of all processes (L06 §2.6). */
export interface HostProcessRow {
  id: string;
  owner: ProcessOwner;
  runId: string | null;
  stepId: string | null;
  identity: HostIdentity;
  argv: readonly string[];
}

export interface HostProcessEnv {
  clock: Clock;
  driver(signal?: AbortSignal): Promise<HostDriver>;
  /**
   * The driver of the connection after the one that was lost. The host is wanted for as long as
   * somebody waits here. Rejects when the signal ends the wait or nobody will reach the host again.
   */
  next(lost: HostDriver, signal: AbortSignal): Promise<HostDriver>;
  /** The driver of the connection that is up, now or later. Nobody connects for this alone. */
  whenUp(signal: AbortSignal): Promise<HostDriver>;
  /** The variables of the host's own settings, each secret looked up for this one command. */
  variables(): Promise<Readonly<Record<string, string>>>;
  rows: {
    newId(): string;
    started(row: HostProcessRow): void;
    ended(id: string, exitCode: number | null): void;
    /** Nobody waits for it any more. What is left of it ends with the next connection. */
    left(id: string): void;
  };
  /** Writes the row of the audit log. Absent for Koda's own work (L24b §5.9). */
  audit?(entry: {
    runId: string | null;
    argv: readonly string[];
    cwd: string;
    exitCode: number | null;
    durationMs: number;
  }): void;
}

/** What tells about the messages and the terminal of the reader, and not about this computer. */
const KEPT = new Set(['LC_ALL', 'TERM', 'COLORTERM', 'NO_COLOR', 'FORCE_COLOR']);
const OURS = new Set(
  [...BASE_ENV, ...Object.values(PLATFORM_ENV).flat(), 'SSH_AUTH_SOCK', 'GNUPGHOME'].filter(
    (name) => !KEPT.has(name),
  ),
);

/** A path, a language or an account of this computer means nothing on the host. */
export function forHost(env: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !OURS.has(name)));
}

/** The command of a call, with the settings of the host below what the caller gives. */
export async function commandOf(env: HostProcessEnv, argv: readonly string[], opts: SpawnOpts) {
  if (opts.sandboxed)
    throw new KodaError('guardrail.denied', { params: { reason: 'sandbox_unavailable' } });
  return {
    argv,
    cwd: opts.cwd,
    env: { ...(await env.variables()), ...forHost(opts.env) },
    ...(opts.forwardAgent ? { agent: true } : {}),
  };
}

export type Exit = Awaited<ProcessHandle['exited']>;

/** The row of a process and its entry in the log, once for its start and once for its end. */
export function record(
  env: HostProcessEnv,
  id: string,
  argv: readonly string[],
  opts: SpawnOpts,
  identity: HostIdentity,
) {
  const { owner = 'tool', runId = null, stepId = null, cwd } = opts;
  const began = env.clock.now();
  env.rows.started({ id, owner, runId, stepId, identity, argv });
  let audited = false;
  const audit = (exitCode: number | null) => {
    if (audited) return;
    audited = true;
    env.audit?.({ runId, argv, cwd, exitCode, durationMs: Math.max(0, env.clock.now() - began) });
  };
  return {
    /** The caller has its answer. The process may be there until the host is back. */
    left() {
      env.rows.left(id);
      audit(null);
    },
    ended(exitCode: number | null) {
      env.rows.ended(id, exitCode);
      audit(exitCode);
    },
  };
}
