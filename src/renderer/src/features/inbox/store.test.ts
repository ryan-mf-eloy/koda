import { beforeEach, describe, expect, it } from 'vitest';
import type { InboxItem } from '@/domain';
import { resetInboxStore, useInboxStore } from './store';

const item = (id: string, kind: InboxItem['kind'], read = false): InboxItem => ({
  id,
  kind,
  title: id,
  body: '',
  href: '/inbox',
  at: '2026-12-10T10:00:00Z',
  read,
});

const store = () => useInboxStore.getState();

describe('inbox store', () => {
  beforeEach(() => {
    resetInboxStore();
    store().seed([item('d', 'decision'), item('m', 'mention'), item('f', 'failed', true)]);
  });

  it('seeds only once', () => {
    store().seed([]);
    expect(store().items).toHaveLength(3);
  });

  it('marks one item read and unread', () => {
    store().markRead('d');
    expect(store().items.find((entry) => entry.id === 'd')?.read).toBe(true);
    store().markRead('d', false);
    expect(store().items.find((entry) => entry.id === 'd')?.read).toBe(false);
  });

  it('marks all read within the current filter and folds read items away', () => {
    store().setFilter('mentions');
    store().markAllRead();
    expect(store().items.map((entry) => entry.read)).toEqual([false, true, true]);
    expect(store().showRead).toBe(false);
    store().setFilter('all');
    expect(store().showRead).toBe(true);
    store().markAllRead();
    expect(store().items.every((entry) => entry.read)).toBe(true);
  });

  it('snoozes and restores', () => {
    store().snooze('m');
    expect(store().snoozed).toEqual(['m']);
    store().unsnooze('m');
    expect(store().snoozed).toEqual([]);
  });

  it('records a decision as read and undoes it', () => {
    store().decide('d', 'approve');
    expect(store().decisions['d']).toBe('approve');
    expect(store().items[0]?.read).toBe(true);
    store().undoDecision('d');
    expect(store().decisions['d']).toBeUndefined();
    expect(store().items[0]?.read).toBe(false);
  });

  it('clears the selection when the filter changes', () => {
    store().select('m');
    store().setFilter('failed');
    expect(store().selectedId).toBeUndefined();
  });
});
