import type { StatusSnapshotEntity } from '@/services';

/**
 * The numbers the bar prints, taken from the Core's snapshot (L22 §5.1, §9): never rebuilt from
 * lists that may be late or paged. `null` is unknown (the snapshot has not arrived): the bar
 * shows a dash, not a count it does not have (AGENTS.md rule 12).
 */

type Snapshot = Pick<StatusSnapshotEntity, 'runningAgents' | 'needsYou' | 'notificationsUnread'>;

export function runningCount(status: Pick<Snapshot, 'runningAgents'> | undefined): number | null {
  return status ? status.runningAgents : null;
}

/**
 * Needs you: the Core's count, plus what only the web build's fixtures hold (tasks and inbox
 * decisions of the older screens, `extra`; empty on the desktop).
 */
export function needsYouCount(
  status: Pick<Snapshot, 'needsYou'> | undefined,
  extra: number,
): number | null {
  return status ? status.needsYou + extra : null;
}

/** Unread notifications: the Core's count plus the web build's fixture items, as above. */
export function unreadCount(
  status: Pick<Snapshot, 'notificationsUnread'> | undefined,
  extra: number,
): number | null {
  return status ? status.notificationsUnread + extra : null;
}

/** What marks a figure of today as less than exact (L21 §5.8, L22 §5.1). */
export type TodayMark = '' | '≥' | '~' | '≥~';

/**
 * `≥` when some request has no price (the money shown is a lower bound), `~` when some request's
 * usage was estimated (L21 §5.8); both when both.
 */
export function todayMark(counts: { unpricedRequests: number; estimatedRequests: number }) {
  const partial = counts.unpricedRequests > 0;
  const estimated = counts.estimatedRequests > 0;
  return `${partial ? '≥' : ''}${estimated ? '~' : ''}` as TodayMark;
}
