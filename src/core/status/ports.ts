import type { TodayUsage } from '@koda/contracts/entities/usage';
import type { StatusSnapshotEntity, StatusWatchItem } from '@koda/contracts/entities/status';
import type { KeyText } from '@koda/contracts/text';

/**
 * Ports of the status module (L22 §3.1). Frozen at the M3 contract freeze as the name and the
 * methods below; L adds methods but does not rename or remove what other packages consume.
 */

// ---------------------------------------------------------------------------------------------
// Offered

export interface StatusStream {
  snapshot(): StatusSnapshotEntity;
  /** Full item first, then patches; `unsubscribe` ends it. */
  subscribe(onItem: (item: StatusWatchItem) => void): { unsubscribe(): void };
}

// ---------------------------------------------------------------------------------------------
// Consumed (implemented in `core/api/compose/live.ts` over S, A, P, L21 and the inbox)

/** A run in state `running` (L22 §5.1 `running[]`). `startedAt` is the run's `started_at` in ms. */
export interface RunningRun {
  agentId: string;
  runId: string;
  sessionId: string;
  conversationId: string;
  startedAt: number;
  activity: KeyText;
}

export interface RunningRuns {
  running(): RunningRun[];
}

/** L25's `needsYou.count` (package A). */
export interface NeedsYouCount {
  count(): number;
}

/** L25 `inbox.counts` unread, not snoozed. */
export interface InboxUnread {
  unread(): number;
}

/** L21 `usage.today`. */
export interface TodayUsageSource {
  today(): TodayUsage;
  /** When the local day ends (UTC ms); absent = no rollover timer. */
  dayEndsAt?(): number;
}

/** L09 §5.16, read at every assembly. */
export interface KillSwitchView {
  isEngaged(): boolean;
}

/** The local sandbox status (P); `null` before it has been probed. */
export interface SandboxView {
  local(): { target: string; status: string } | null;
}
