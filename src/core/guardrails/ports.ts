import type {
  ApprovalAnswer,
  ApprovalDetails,
  ApprovalKind,
} from '@koda/contracts/entities/approval';
import type { EffectiveMode, ReasonCode, TaintState } from '@koda/contracts/entities/guardrails';
import type { ToolClass } from '@koda/contracts/entities/tool';
import type { WriteTx } from '../db';

/**
 * Ports of the guardrails module (L09). Frozen at the M3 contract freeze as names and the
 * cross-package methods below; G (policy) and A (approvals, budgets, kill switch, limits) add
 * methods but do not rename or remove what other packages consume.
 */

// ---------------------------------------------------------------------------------------------
// Offered

/** One tool call as the pipeline (T) presents it to `decide` (L09 §5.3). */
export interface DecisionInput {
  runId: string;
  stepId: string;
  agentId: string;
  sessionId: string;
  toolName: string;
  classes: readonly ToolClass[];
  argsDigest: string;
  /** Canonical, redacted args the matchers read (command argv, paths, host, recipients). */
  args: Readonly<Record<string, unknown>>;
}

export interface Decision {
  decision: 'allow' | 'ask' | 'deny';
  reasonCodes: readonly ReasonCode[];
  effectiveMode: EffectiveMode;
  taint: TaintState;
  ruleId: string | null;
  /** Card rows when `decision = 'ask'`; the pipeline hands them to `Approvals.raise`. */
  details: ApprovalDetails | null;
}

/** G: the synchronous policy (L09 §8: p99 < 1 ms). */
export interface Guardrails {
  decide(input: DecisionInput): Decision;
  /** Classes a run may see at all (X drops tools whose classes are all denied, L08 AC 6). */
  visibleClasses(runId: string): readonly ToolClass[];
  effectiveMode(runId: string): EffectiveMode;
}

/** G: session and file taint (L09 §4.3, §5.15). */
export interface Taint {
  state(sessionId: string): TaintState;
  /** Fork, rewind, handoff and inherit copy the source session's row (R56). */
  seed(fromSessionId: string, toSessionId: string, tx: WriteTx): void;
  markFile(
    input: {
      path: string;
      hostId: string | null;
      sha256: string;
      sessionId: string;
      runId: string;
    },
    tx: WriteTx,
  ): void;
}

/** A: raising and resolving approvals (L09 §5.8). */
export interface RaiseApprovalInput {
  kind: ApprovalKind;
  runId: string | null;
  stepId: string | null;
  details: ApprovalDetails;
  options: readonly ApprovalAnswer[];
  reasonCodes: readonly ReasonCode[];
}

export interface Approvals {
  raise(input: RaiseApprovalInput, tx: WriteTx): { approvalId: string };
}

/** A: the kill switch (L09 §5.16). */
export interface KillSwitch {
  isEngaged(): boolean;
}
