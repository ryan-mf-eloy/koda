import type { ChangeFeed, Db, EventCursors } from '../../db';
import type { Clock } from '../../kernel';
import type { InboxResolver, InboxWriter } from '../ports';

/**
 * Ports of the inbox producers and the needs-you projection (L25 §5.2, §5.13; package A wave 2).
 * The run and approval stores belong to S and A (`core/engine`, `core/guardrails`): the consumers
 * read them only through `InboxSources`, implemented in `core/api/compose/needs-you.ts`.
 */

/** The `runs` facts a producer or the projection reads (L06 §2.3). */
export interface RunSnapshot {
  id: string;
  agentId: string;
  conversationId: string;
  /** `runs.status` (L06 §4.1). */
  status: string;
  resumeTo: string | null;
  /** `runs.hold_reason` while `held`. */
  holdReason: string | null;
  /** `runs.hold_until` (UTC ms): a hold with a known end clears by itself. */
  holdUntil: number | null;
  parentRunId: string | null;
  /** The message the run answered: a failed run's Retry uses it (`runs.retry`). */
  inputMessageId: string | null;
  taskId: string | null;
  /** Set on a run that an automation started. */
  automationRunId: string | null;
  /** `runs.updated_at`: when a rebuild says the run became blocked. */
  changedAt: number;
  /** A step of the run is `unknown` (L06 §6.2). */
  hasUnknownStep: boolean;
}

/** The `approvals` facts a producer or the projection reads (L09 §2.1). */
export interface ApprovalSnapshot {
  id: string;
  kind: string;
  state: 'pending' | 'answered' | 'expired' | 'cancelled';
  runId: string | null;
  agentId: string | null;
  conversationId: string | null;
  messageId: string | null;
  /** The tool name or redacted target the card shows (`{{title}}`). */
  title: string;
  /** The run waits on it (L09 §5.8.1 "Blocks the run"). */
  blocking: boolean;
  requestedAt: number;
  expiresAt: number | null;
}

export interface InboxSources {
  run(runId: string): RunSnapshot | undefined;
  approval(approvalId: string): ApprovalSnapshot | undefined;
  /** Pending blocking approvals of a run, oldest first. */
  pendingBlocking(runId: string): ApprovalSnapshot[];
  /** Pending approvals that block no run (no run, or L09 §5.8.1 "Blocks the run: no"). */
  pendingStandalone(): ApprovalSnapshot[];
  /** Runs that may be blocked on the user (rebuild): waiting, held, interrupted or with an unknown step. */
  candidateRuns(): RunSnapshot[];
  agentName(agentId: string): string | undefined;
}

/** What the consumers need to run (the kernel's services plus the inbox's write port). */
export interface InboxConsumerDeps {
  db: Db;
  feed: ChangeFeed;
  cursors: EventCursors;
  clock: Clock;
  inbox: InboxWriter & InboxResolver;
  sources: InboxSources;
  bus: { emit(name: 'needs_you.changed', payload: { count: number }): void };
  warn(message: string, fields: Record<string, unknown>): void;
  /** Subscribes to the kernel bus `feed.appended`; returns the unsubscribe. */
  onFeedAppended(handler: () => void): () => void;
}

export interface InboxConsumers {
  /** Catches up from the cursors (a missing needs-you cursor rebuilds) and follows the feed. */
  start(): void;
  stop(): void;
  /** Processes every pending event now (tests and `start`). */
  drain(): void;
  /** `needs-you.rebuild` (L25 §2.4): the rows of runs and pending approvals from their stores. */
  rebuild(): void;
}
