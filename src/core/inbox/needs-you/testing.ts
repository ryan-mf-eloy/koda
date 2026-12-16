import { waitsForApproval } from './reason';
import type { Db } from '../../db';
import type { ApprovalSnapshot, InboxSources, RunSnapshot } from '../producers/ports';

/**
 * Test-only fake of the stores the needs-you consumers read (S's `runs`, A's `approvals`, L's
 * agents directory). Reached only from `*.test.ts`.
 */

/** A well-formed id (`<prefix>_` + 26 characters) for test rows. */
export const nid = (prefix: string, n: number): string =>
  `${prefix}_${String(n).padStart(26, '0')}`;

export interface FakeSources extends InboxSources {
  runs: Map<string, RunSnapshot>;
  approvals: Map<string, ApprovalSnapshot>;
}

export function fakeSources(): FakeSources {
  const runs = new Map<string, RunSnapshot>();
  const approvals = new Map<string, ApprovalSnapshot>();
  const pending = (a: ApprovalSnapshot) => a.state === 'pending';
  return {
    runs,
    approvals,
    run: (id) => runs.get(id),
    approval: (id) => approvals.get(id),
    pendingBlocking: (runId) =>
      [...approvals.values()].filter((a) => pending(a) && a.blocking && a.runId === runId),
    pendingStandalone: () =>
      [...approvals.values()].filter((a) => pending(a) && (!a.blocking || a.runId === null)),
    candidateRuns: () =>
      [...runs.values()].filter(
        (r) =>
          waitsForApproval(r) ||
          ['waiting_input', 'held', 'interrupted'].includes(r.status) ||
          r.hasUnknownStep,
      ),
    agentName: () => 'Ada',
  };
}

/** Foreign keys of rows the fake stores do not hold (the item's agent) are not under test here. */
export function relaxForeignKeys(db: Db): void {
  db.conn.pragma('foreign_keys = OFF');
}
