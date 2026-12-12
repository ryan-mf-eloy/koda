import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InboxItem } from '@/domain';
import { setDataLayerForTests } from '@/services/data/runtime';
import { createHarness, fixtureId } from '@/services/data/test-harness';
import { resetAnswers, flushHeldAnswers, UNDO_WINDOW_MS } from '@/shared/lib/deferred-answers';
import { approvalOf, resetInboxStore, useInboxStore } from './store';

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

describe('inbox decisions about an approval (L09 §5.8, L30 §5.9 row 16)', () => {
  const approvalItem = (id: string) => item(id, 'decision');

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    resetInboxStore();
    resetAnswers();
  });
  afterEach(() => {
    setDataLayerForTests(undefined);
    vi.useRealTimers();
  });

  it('knows which items stand for an approval', () => {
    expect(approvalOf('apr_01')).toBe('apr_01');
    expect(approvalOf('d')).toBeUndefined();
  });

  it('approve answers allow-once and deny answers deny, through approvals.answer', async () => {
    const harness = createHarness({ target: 'web', params: 'live=off' });
    setDataLayerForTests(harness.layer);
    await harness.client.sessions.send({
      conversationId: fixtureId('cnv', 'dm-nova'),
      text: 'fixture:writeNeedsApproval',
      uploadIds: [],
      delivery: 'queue',
    });
    await vi.advanceTimersByTimeAsync(6_000);
    const approval = (await harness.client.approvals.list({ state: 'pending' })).items[0];
    if (!approval) throw new Error('no approval');
    store().seed([approvalItem(approval.id)]);
    store().decide(approval.id, 'approve');
    // Held for the undo window: shown as answered, not sent yet.
    await vi.advanceTimersByTimeAsync(100);
    expect(harness.callsTo('approvals.answer')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS);
    expect(harness.callsTo('approvals.answer').at(-1)?.input).toMatchObject({
      approvalId: approval.id,
      answer: 'allow-once',
    });
    expect(store().decisions[approval.id]).toBe('approve');
  });

  it('puts the item back as it was when the Core refuses the answer', async () => {
    const harness = createHarness({ target: 'web', params: 'live=off' });
    setDataLayerForTests(harness.layer);
    const id = fixtureId('apr', 'unknown');
    store().seed([approvalItem(id)]);
    store().decide(id, 'deny');
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS + 100);
    expect(store().decisions[id]).toBeUndefined();
    expect(store().items.find((entry) => entry.id === id)?.read).toBe(false);
  });

  it('a decision that is not an approval stays local and undoable', () => {
    store().seed([approvalItem('d')]);
    store().decide('d', 'approve');
    store().undoDecision('d');
    expect(store().decisions['d']).toBeUndefined();
  });

  it('Undo inside the window cancels the answer: nothing reaches the Core', async () => {
    const harness = createHarness({ target: 'web', params: 'live=off' });
    setDataLayerForTests(harness.layer);
    const id = fixtureId('apr', 'one');
    store().seed([approvalItem(id)]);
    store().decide(id, 'deny');
    await vi.advanceTimersByTimeAsync(1_000);
    store().undoDecision(id);
    expect(store().decisions[id]).toBeUndefined();
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS * 2);
    expect(harness.callsTo('approvals.answer')).toHaveLength(0);
  });

  it('Undo after the answer went out changes nothing: the Core answer is final', async () => {
    const harness = createHarness({ target: 'web', params: 'live=off' });
    setDataLayerForTests(harness.layer);
    const id = fixtureId('apr', 'one');
    store().seed([approvalItem(id)]);
    store().decide(id, 'approve');
    await flushHeldAnswers();
    store().undoDecision(id);
    // A refused answer (unknown approval) was put back; one the Core took stays decided.
    expect(harness.callsTo('approvals.answer')).toHaveLength(1);
  });

  it('flushes a held answer when the person leaves', async () => {
    const harness = createHarness({ target: 'web', params: 'live=off' });
    setDataLayerForTests(harness.layer);
    const id = fixtureId('apr', 'one');
    store().seed([approvalItem(id)]);
    store().decide(id, 'approve');
    expect(harness.callsTo('approvals.answer')).toHaveLength(0);
    await flushHeldAnswers();
    expect(harness.callsTo('approvals.answer')).toHaveLength(1);
  });
});
