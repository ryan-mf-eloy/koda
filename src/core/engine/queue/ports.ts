import type { KodaErrorCode } from '@koda/contracts/errors';
import type { PermissionMode } from '@koda/contracts/entities/common';
import type { MessageAuthor } from '@koda/contracts/entities/message';
import type { MessageBlockEntity } from '@koda/contracts/entities/message-blocks';
import type { InstructionSource, RunTrigger } from '@koda/contracts/entities/session';
import type { UsagePurpose } from '@koda/contracts/entities/usage';
import type { Id } from '@koda/contracts/ids';
import type { Principal } from '@koda/contracts/principal';
import type { WriteTx } from '../../db';

/** A limit the run inherits from what started it, kept with the run (L09 §5.1). */
export interface ModeCapInput {
  mode: PermissionMode;
  /** `delegation`: the caller's effective mode. `origin`: the task or routine an agent wrote. */
  from: 'delegation' | 'origin';
}

/** Why the model calls of a run are made (L21 §5.1). */
export type RunPurpose = Extract<
  UsagePurpose,
  'chat' | 'sub-agent' | 'automation' | 'routing' | 'review' | 'explain-failure'
>;

/** Who and what the run answers for. Every field is stated: a caller without a value passes null. */
export interface RunProvenance {
  trigger: RunTrigger;
  purpose: RunPurpose;
  principal: Principal;
  unattended: boolean;
  instructionSource: InstructionSource;
  modeCap: ModeCapInput | null;
  /** Automation and task hops behind this run (L09 §5.6.3). */
  chainDepth: number;
  /** Delegation levels below the root run (L19 §5.3). */
  depth: number;
  parentRunId: string | null;
  rootRunId: string | null;
  retryOfRunId: string | null;
  taskId: string | null;
  automationRunId: string | null;
  /** The blocked ancestor whose agent slot this run uses (L19 §5.3). */
  lenderRunId: string | null;
}

export interface WorkRunStart extends RunProvenance {
  agentId: string;
  conversationId: string;
  /** `fresh` closes the active session and opens an empty one; refused while it has a live run. */
  session: 'active' | 'fresh';
  /** Sources that taint the session with this run (L09 §4.3); empty leaves its state alone. */
  taint: readonly string[];
  /** The input the run starts from. Its text is never read for commands or mentions. */
  message: { author: MessageAuthor; blocks: readonly MessageBlockEntity[] };
  /** Prefixed by the caller's own kind (`task:`, `automation:`). A repeat returns the first run. */
  idempotencyKey: string | null;
}

export interface StartedRun {
  runId: Id<'run'>;
  conversationId: Id<'cnv'>;
  sessionId: Id<'ses'>;
  messageId: Id<'msg'>;
}

export type WorkRunResult =
  | ({ status: 'queued' } & StartedRun)
  | ({ status: 'duplicate' } & StartedRun)
  /** Nothing was written. The caller decides what the refusal means for its own row. */
  | { status: 'refused'; code: KodaErrorCode; params?: Record<string, string | number> };

/**
 * The only way tasks, automations, channels and workers create a run (L06 §5.3 rule 9). It joins the
 * caller's transaction, so the run and the row that asked for it commit together or not at all.
 */
export interface WorkRuns {
  start(tx: WriteTx, input: WorkRunStart): WorkRunResult;
}
