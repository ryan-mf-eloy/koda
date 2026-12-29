import type { EventName } from '@koda/contracts/events';
import type { StoredEvent } from '../../db';

/** The stored events the inbox consumers read (L18 §2.5, L25 §3.4). */

export const CONSUMED_EVENTS = [
  'integration.account_expired',
  'integration.account_error',
  'mcp.auth_required',
  'mcp.server_failed',
  'mcp.runtime_failed',
  'approval.requested',
  'approval.resolved',
  'approval.expired',
  'run.queued',
  'run.started',
  'run.held',
  'run.waiting',
  'run.resumed',
  'run.paused',
  'run.completed',
  'run.failed',
  'run.cancelled',
  'run.interrupted',
  'step.outcome_unknown',
] as const satisfies readonly EventName[];

/** What both the items and the needs-you rows of held pushes follow (L17 §4.6). */
export const PUSH_EVENTS = [
  'task.push_pending',
  'task.push_resolved',
] as const satisfies readonly EventName[];

/** What only makes, or closes, an item (L25 §5.2): tasks, workers, rules, mentions and drops. */
export const WORK_EVENTS = [
  'message.mentioned_user',
  'rule.pending_confirmation',
  'rule.updated',
  'rule.deleted',
  'task.assigned',
  'task.routing_failed',
  'task.sync_conflict',
  'task_source.changed',
  'worker.failed',
  'worker.finished',
  'automation.run_skipped',
  'bridge.message_dropped',
  'integration.events_failing',
  'event_subscription.changed',
] as const satisfies readonly EventName[];

/** What only tells: budgets, plan limits, default models and skills (L25 §5.2, R4664). */
export const NOTICE_EVENTS = [
  'budget.warned',
  'usage_alert.triggered',
  'provider.defaults_changed',
  'skill.external_edit_detected',
] as const satisfies readonly EventName[];

/** What takes a page away, and with it the items that open it (L25 §5.6, R4719). */
export const ENDED_EVENTS = [
  'conversation.deleted',
  'agent.deleted',
  'automation.deleted',
  'repo.removed',
] as const satisfies readonly EventName[];

export type ConsumedName =
  | (typeof CONSUMED_EVENTS)[number]
  | (typeof PUSH_EVENTS)[number]
  | (typeof WORK_EVENTS)[number]
  | (typeof NOTICE_EVENTS)[number]
  | (typeof ENDED_EVENTS)[number];

export type ConsumedEvent = StoredEvent<ConsumedName>;
