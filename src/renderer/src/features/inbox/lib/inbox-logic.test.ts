import { describe, expect, it } from 'vitest';
import type { InboxItem } from '@/domain';
import { matchesFilter, sortItems, stepSelection, unreadCounts, visibleItems } from './inbox-logic';

const item = (id: string, kind: InboxItem['kind'], at: string, read = false): InboxItem => ({
  id,
  kind,
  title: id,
  body: '',
  href: '/inbox',
  at,
  read,
});

const items = [
  item('mention', 'mention', '2026-12-10T10:00:00Z'),
  item('decision', 'decision', '2026-12-10T08:00:00Z'),
  item('failed', 'failed', '2026-12-10T09:00:00Z'),
  item('old-finished', 'finished', '2026-12-09T09:00:00Z', true),
  item('new-finished', 'finished', '2026-12-10T11:00:00Z', true),
  item('automation', 'automation', '2026-12-10T07:00:00Z'),
  item('review', 'review', '2026-12-10T06:00:00Z', true),
];

describe('filters', () => {
  it('maps tabs to kinds', () => {
    expect(matchesFilter(items[1]!, 'needs-you')).toBe(true);
    expect(matchesFilter(items[6]!, 'needs-you')).toBe(true);
    expect(matchesFilter(items[0]!, 'mentions')).toBe(true);
    expect(matchesFilter(items[5]!, 'finished')).toBe(true);
    expect(matchesFilter(items[2]!, 'finished')).toBe(false);
    expect(items.every((entry) => matchesFilter(entry, 'all'))).toBe(true);
  });

  it('counts unread per tab, skipping snoozed', () => {
    expect(unreadCounts(items)).toEqual({
      all: 4,
      'needs-you': 1,
      mentions: 1,
      finished: 1,
      failed: 1,
    });
    expect(unreadCounts(items, ['decision'])['needs-you']).toBe(0);
  });
});

describe('sortItems', () => {
  it('puts unread first by urgency, then read by recency', () => {
    expect(sortItems(items).map((entry) => entry.id)).toEqual([
      'decision',
      'failed',
      'mention',
      'automation',
      'new-finished',
      'review',
      'old-finished',
    ]);
  });
});

describe('visibleItems', () => {
  it('applies filter, snooze and the read toggle', () => {
    expect(visibleItems(items, { filter: 'finished' }).map((entry) => entry.id)).toEqual([
      'automation',
      'new-finished',
      'old-finished',
    ]);
    expect(
      visibleItems(items, { filter: 'finished', showRead: false }).map((entry) => entry.id),
    ).toEqual(['automation']);
    expect(visibleItems(items, { filter: 'all', snoozed: ['decision'] })[0]?.id).toBe('failed');
  });
});

describe('stepSelection', () => {
  const ids = ['a', 'b', 'c'];
  it('moves and clamps', () => {
    expect(stepSelection(ids, 'a', 1)).toBe('b');
    expect(stepSelection(ids, 'c', 1)).toBe('c');
    expect(stepSelection(ids, 'a', -1)).toBe('a');
  });
  it('starts at the top without a selection', () => {
    expect(stepSelection(ids, undefined, 1)).toBe('a');
    expect(stepSelection([], 'a', 1)).toBeUndefined();
  });
});
