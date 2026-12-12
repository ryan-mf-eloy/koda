import type { ReasonCode } from '@koda/contracts/entities/guardrails';
import type { Decision } from '../ports';

/**
 * The next-turn retry grant of external runtimes (L09 §5.8.2 item 7, R76) and the re-raise
 * marker of an expired `limit` / `budget` approval of an external run. Both live **in memory**
 * with the run, never in a column: a Core restart loses them, and the run is then held
 * `approval-expired` again.
 */

export interface RetryGrant {
  toolName: string;
  /** The canonical input hash (`tool_calls.args_digest`) of the call that timed out. */
  inputHash: string;
  /** The reason set of the expired approval. */
  reasons: readonly ReasonCode[];
  approvalId: string;
}

export interface RetryGrants {
  grant(runId: string, grant: RetryGrant): void;
  /**
   * Whether the CLI's repeat is allowed by the grant. `decide` ran in full: the grant is used
   * only when that call is the same tool and input and `decide` asked for no reason outside the
   * grant's set (and denied nothing). A matching call with any new reason lapses the grant; any
   * other call leaves it untouched.
   */
  consume(
    runId: string,
    call: { toolName: string; inputHash: string },
    decision: Decision,
  ): boolean;
  /** The approval to raise again before the run's next turn starts (`limit`, `budget`). */
  markReraise(runId: string, approvalId: string): void;
  takeReraise(runId: string): string | undefined;
  /** The grant lapses at the end of that turn. */
  endTurn(runId: string): void;
  has(runId: string): boolean;
}

export function createRetryGrants(): RetryGrants {
  const grants = new Map<string, RetryGrant>();
  const reraise = new Map<string, string>();
  return {
    grant(runId, grant) {
      grants.set(runId, grant);
    },
    consume(runId, call, decision) {
      const grant = grants.get(runId);
      if (!grant || grant.toolName !== call.toolName || grant.inputHash !== call.inputHash) {
        return false;
      }
      grants.delete(runId);
      if (decision.decision !== 'ask') return false;
      const allowed = new Set<string>(grant.reasons);
      return decision.reasonCodes.every((code) => allowed.has(code));
    },
    markReraise(runId, approvalId) {
      reraise.set(runId, approvalId);
    },
    takeReraise(runId) {
      const id = reraise.get(runId);
      reraise.delete(runId);
      return id;
    },
    endTurn(runId) {
      grants.delete(runId);
    },
    has: (runId) => grants.has(runId),
  };
}
