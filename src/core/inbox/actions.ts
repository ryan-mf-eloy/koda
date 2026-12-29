import type { InboxAction, InboxVariant } from '@koda/contracts/entities/inbox';

/** Literals, so the check of message keys finds them. */
const ACTIONS = {
  open: { id: 'open', labelKey: 'inbox.action.open' },
  openBudgets: { id: 'open-budgets', labelKey: 'inbox.action.open_budgets' },
  review: { id: 'review', labelKey: 'inbox.action.review' },
  retry: { id: 'retry', labelKey: 'inbox.action.retry' },
  continueWithout: { id: 'continue-without', labelKey: 'inbox.action.continue_without' },
  resume: { id: 'resume', labelKey: 'inbox.action.resume' },
  stop: { id: 'stop', labelKey: 'inbox.action.stop' },
  sendAll: { id: 'send-all', labelKey: 'inbox.action.send_all' },
  discardAll: { id: 'discard-all', labelKey: 'inbox.action.discard_all' },
  apply: { id: 'apply', labelKey: 'inbox.action.apply' },
  discard: { id: 'discard', labelKey: 'inbox.action.discard' },
  runNow: { id: 'run-now', labelKey: 'inbox.action.run_now' },
} as const satisfies Record<string, InboxAction>;

export interface ActionFacts {
  variant: string | null;
  title_key: string;
  runtime: string | null;
  message_id: string | null;
  waiting: number;
}

/**
 * What can be done with an item (L25 §5.2.1). An item whose question was settled only opens: its
 * run went on, or the pushes were sent.
 */
export function actionsOf(row: ActionFacts): InboxAction[] {
  const a = ACTIONS;
  const waiting = row.waiting === 1;
  switch (row.variant as InboxVariant | null) {
    case 'approval-expired': {
      if (!waiting) return [a.open];
      // L06 §4.1: a runtime that is not Koda's own cannot be asked the same question again.
      const retry = row.runtime === 'native' ? [a.retry] : [];
      return [...retry, a.continueWithout, a.stop];
    }
    case 'budget':
      return [a.openBudgets, a.stop];
    case 'run-failed':
      return row.message_id === null ? [a.open] : [a.retry, a.open];
    case 'interrupted':
      return waiting ? [a.resume, a.stop] : [a.open];
    case 'held': {
      if (!waiting) return [a.open];
      const retry = row.title_key === 'inbox.run_held.usage-limit' ? [a.retry] : [];
      return [...retry, a.open, a.stop];
    }
    case 'external-runtime':
      return [a.review, a.open];
    case 'task-push':
      return waiting ? [a.sendAll, a.discardAll, a.open] : [a.open];
    case 'deferred-write':
      return waiting ? [a.apply, a.discard, a.open] : [a.open];
    case 'deferred-worker':
      return waiting ? [a.runNow, a.discard] : [a.open];
    default:
      return [a.open];
  }
}
