import type { WriteTx } from '../../db';
import { approvalKey, chatHref, isStandalone } from '../producers/keys';
import type { ConsumedEvent } from '../producers/events';
import type { ApprovalSnapshot, InboxConsumerDeps } from '../producers/ports';
import { runReason, runTitle, waitsForApproval } from './reason';
import {
  deleteProducedRows,
  deleteRow,
  getRow,
  itemOfKey,
  putRow,
  sameRow,
  type NeedsYouRow,
} from './store';

type Deps = Pick<InboxConsumerDeps, 'sources' | 'inbox'>;

/**
 * The needs-you projection of runs and approvals (L25 §5.13). A row is derived from the current
 * state of the run (or approval), so replaying an event is harmless; `pending_since` is kept while
 * a run moves between reasons and reset when it leaves the table. Every function returns whether
 * a row changed.
 */
export function createProjection(deps: Deps) {
  const { sources, inbox } = deps;

  /** Removes a row and reads out the items that stood for it (§4.1, tasks-usage #16). */
  function remove(tx: WriteTx, key: string): boolean {
    if (!deleteRow(tx, key)) return false;
    inbox.resolve({ needsYouKey: key }, 'closed', tx);
    return true;
  }

  function put(tx: WriteTx, row: NeedsYouRow): boolean {
    const before = getRow(tx, row.key);
    if (before && sameRow(before, row)) return false;
    putRow(tx, row);
    return true;
  }

  function recomputeRun(
    tx: WriteTx,
    runId: string,
    at: number,
    options: { skipInterrupted?: boolean } = {},
  ): boolean {
    const key = `run:${runId}`;
    const run = sources.run(runId);
    const found = run
      ? runReason(run, waitsForApproval(run) ? sources.pendingBlocking(runId) : [], options)
      : undefined;
    if (!run || !found) return remove(tx, key);
    const title = runTitle(run, found, sources.agentName(run.agentId) ?? '');
    const approval = found.approval;
    return put(tx, {
      key,
      reason: found.reason,
      runId,
      approvalId: approval?.id ?? null,
      agentId: run.agentId,
      conversationId: run.conversationId,
      taskId: run.taskId,
      inboxItemId: itemOfKey(tx, key),
      titleKey: title.key,
      titleParams: title.params,
      href: chatHref(run.conversationId, approval?.messageId),
      pendingSince: getRow(tx, key)?.pendingSince ?? approval?.requestedAt ?? at,
      expiresAt: approval?.expiresAt ?? null,
    });
  }

  function putStandalone(tx: WriteTx, approval: ApprovalSnapshot, at: number): boolean {
    const key = approvalKey(approval);
    const agent = approval.agentId ? (sources.agentName(approval.agentId) ?? '') : '';
    return put(tx, {
      key,
      reason: 'approval',
      runId: approval.runId,
      approvalId: approval.id,
      agentId: approval.agentId,
      conversationId: approval.conversationId,
      taskId: null,
      inboxItemId: itemOfKey(tx, key),
      titleKey: `inbox.decision.${approval.kind}`,
      titleParams: { agent, title: approval.title },
      href: chatHref(approval.conversationId, approval.messageId),
      pendingSince: getRow(tx, key)?.pendingSince ?? at,
      expiresAt: approval.expiresAt,
    });
  }

  return {
    apply(event: ConsumedEvent, tx: WriteTx): boolean {
      switch (event.name) {
        case 'approval.requested': {
          const approval = sources.approval(event.payload.approvalId);
          if (approval?.state !== 'pending') return false;
          if (isStandalone(approval)) return putStandalone(tx, approval, event.at);
          return approval.runId ? recomputeRun(tx, approval.runId, event.at) : false;
        }
        case 'approval.resolved':
        case 'approval.expired': {
          const approvalId = event.payload.approvalId;
          const approval = sources.approval(approvalId);
          const removed = remove(tx, `apr:${approvalId}`);
          const runId =
            approval?.runId ?? ('runId' in event.payload ? event.payload.runId : undefined);
          return (runId ? recomputeRun(tx, runId, event.at) : false) || removed;
        }
        case 'step.outcome_unknown':
          return recomputeRun(tx, event.payload.runId, event.at);
        default:
          if (!('runId' in event.payload)) return false;
          return recomputeRun(tx, event.payload.runId, event.at, {
            skipInterrupted: event.name === 'run.interrupted' && event.payload.autoResume === true,
          });
      }
    },

    /** `needs-you.rebuild` (§2.4): the rows of runs and pending approvals from their stores. */
    rebuild(tx: WriteTx): void {
      deleteProducedRows(tx);
      for (const run of sources.candidateRuns()) recomputeRun(tx, run.id, run.changedAt);
      for (const approval of sources.pendingStandalone()) {
        putStandalone(tx, approval, approval.requestedAt);
      }
    },
  };
}
