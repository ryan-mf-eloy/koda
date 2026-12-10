import type { InboxItem } from '@/domain';

export const FILTERS = ['all', 'needs-you', 'mentions', 'finished', 'failed'] as const;
export type InboxFilter = (typeof FILTERS)[number];
export type InboxKind = InboxItem['kind'];

const filterKinds: Record<Exclude<InboxFilter, 'all'>, InboxKind[]> = {
  'needs-you': ['decision', 'review'],
  mentions: ['mention'],
  finished: ['finished', 'automation'],
  failed: ['failed'],
};

/** Lower is more urgent. */
export const URGENCY: Record<InboxKind, number> = {
  decision: 0,
  failed: 1,
  review: 2,
  mention: 3,
  finished: 4,
  automation: 5,
};

export function matchesFilter(item: InboxItem, filter: InboxFilter): boolean {
  return filter === 'all' || filterKinds[filter].includes(item.kind);
}

/** Unread first (most urgent, then newest); read items after, newest first. */
export function sortItems(items: InboxItem[]): InboxItem[] {
  return [...items].sort((a, b) => {
    if (a.read !== b.read) return a.read ? 1 : -1;
    if (!a.read && URGENCY[a.kind] !== URGENCY[b.kind]) return URGENCY[a.kind] - URGENCY[b.kind];
    return b.at.localeCompare(a.at);
  });
}

export interface VisibleOptions {
  filter: InboxFilter;
  snoozed?: readonly string[];
  /** Include read items. */
  showRead?: boolean;
}

/** The rows the list shows for a filter, sorted. */
export function visibleItems(
  items: InboxItem[],
  { filter, snoozed = [], showRead = true }: VisibleOptions,
): InboxItem[] {
  return sortItems(
    items.filter(
      (item) =>
        matchesFilter(item, filter) && !snoozed.includes(item.id) && (showRead || !item.read),
    ),
  );
}

/** Unread count per filter (snoozed items excluded). */
export function unreadCounts(
  items: InboxItem[],
  snoozed: readonly string[] = [],
): Record<InboxFilter, number> {
  const counts = Object.fromEntries(FILTERS.map((filter) => [filter, 0])) as Record<
    InboxFilter,
    number
  >;
  for (const item of items) {
    if (item.read || snoozed.includes(item.id)) continue;
    for (const filter of FILTERS) if (matchesFilter(item, filter)) counts[filter] += 1;
  }
  return counts;
}

/** Sets `read` on the given ids. */
export function setRead(items: InboxItem[], ids: readonly string[], read: boolean): InboxItem[] {
  return items.map((item) =>
    ids.includes(item.id) && item.read !== read ? { ...item, read } : item,
  );
}

/** The id `step` rows away from `currentId`, clamped to the list. */
export function stepSelection(
  ids: readonly string[],
  currentId: string | undefined,
  step: number,
): string | undefined {
  if (!ids.length) return undefined;
  const index = currentId ? ids.indexOf(currentId) : -1;
  if (index < 0) return ids[0];
  return ids[Math.min(ids.length - 1, Math.max(0, index + step))];
}
