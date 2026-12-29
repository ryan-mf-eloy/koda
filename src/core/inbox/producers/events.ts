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

export type ConsumedName = (typeof CONSUMED_EVENTS)[number];

export type ConsumedEvent = StoredEvent<ConsumedName>;
