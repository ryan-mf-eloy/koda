import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InboxItem } from '@/domain';
import { setDataLayerForTests } from '@/services/data/runtime';
import { createHarness, fixtureId } from '@/services/data/test-harness';
import {
  answerEntry,
  dropHeldAnswer,
  resetAnswers,
  flushHeldAnswers,
  UNDO_WINDOW_MS,
} from '@/shared/lib/deferred-answers';
import { rememberApprovals, resetApprovalFacts } from '@/shared/lib/approval-facts';
import { answerFor, approvalOf, resetInboxStore, useInboxStore } from './store';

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

describe('inbox Approve and Deny map to the approval’s own options (adv-m3 #26)', () => {
  it('picks the first option of its kind that the approval offers', () => {
    expect(answerFor('approve', ['allow-once', 'always-allow', 'deny'])).toBe('allow-once');
    expect(answerFor('deny', ['allow-once', 'always-allow', 'deny'])).toBe('deny');
    // A limit and a budget approval offer continue/stop and extend/stop.
    expect(answerFor('approve', ['continue', 'stop'])).toBe('continue');
    expect(answerFor('deny', ['continue', 'stop'])).toBe('stop');
    expect(answerFor('approve', ['extend', 'stop'])).toBe('extend');
    // Did this happen?: confirming it happened is Approve; Skip is the way out.
    expect(answerFor('approve', ['happened', 'run_again', 'skip'])).toBe('happened');
    expect(answerFor('deny', ['happened', 'run_again', 'skip'])).toBe('skip');
  });

  it('falls back to allow-once and deny while the options are not known', () => {
    expect(answerFor('approve', undefined)).toBe('allow-once');
    expect(answerFor('deny', undefined)).toBe('deny');
  });
});

describe('inbox decisions use the approval’s expiry and options (adv-m3 #3, #26)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    resetInboxStore();
    resetAnswers();
    resetApprovalFacts();
  });
  afterEach(() => {
    setDataLayerForTests(undefined);
    vi.useRealTimers();
  });

  it('shortens a held answer when the details arrive after the click', async () => {
    const harness = createHarness({ target: 'web', params: 'live=off' });
    setDataLayerForTests(harness.layer);
    const id = fixtureId('apr', 'late');
    store().seed([item(id, 'decision')]);
    store().decide(id, 'approve');
    expect(answerEntry(id)?.phase).toBe('held');
    rememberApprovals([
      {
        id,
        expiresAt: new Date(Date.now() + 2_500).toISOString(),
        options: ['extend', 'stop'],
      },
    ]);
    await vi.advanceTimersByTimeAsync(50);
    expect(harness.callsTo('approvals.answer').at(-1)?.input).toMatchObject({ answer: 'extend' });
  });

  it('keeps a new choice even when the previous send is refused', async () => {
    const harness = createHarness({ target: 'web', params: 'live=off' });
    setDataLayerForTests(harness.layer);
    const id = fixtureId('apr', 'unknown');
    rememberApprovals([{ id, expiresAt: null, options: ['allow-once', 'deny'] }]);
    store().seed([item(id, 'decision')]);
    store().decide(id, 'approve');
    const first = flushHeldAnswers();
    store().decide(id, 'deny');
    await first;
    expect(answerEntry(id)?.phase).toBe('held');
    expect(store().decisions[id]).toBe('deny');
    expect(store().items[0]?.read).toBe(true);
    store().undoDecision(id);
  });

  it('restores the inbox entry when another screen reports closure', () => {
    const id = fixtureId('apr', 'closed');
    rememberApprovals([{ id, expiresAt: null, options: ['allow-once', 'deny'] }]);
    store().seed([item(id, 'decision')]);
    store().decide(id, 'approve');
    expect(dropHeldAnswer(id)).toBe(true);
    expect(store().decisions[id]).toBeUndefined();
    expect(store().items[0]?.read).toBe(false);
  });

  it('sends Approve of a budget approval as extend, not allow-once', async () => {
    const harness = createHarness({ target: 'web', params: 'live=off' });
    setDataLayerForTests(harness.layer);
    const id = fixtureId('apr', 'budget');
    rememberApprovals([{ id, expiresAt: null, options: ['extend', 'stop'] }]);
    store().seed([item(id, 'decision')]);
    store().decide(id, 'approve');
    await flushHeldAnswers();
    expect(harness.callsTo('approvals.answer').at(-1)?.input).toMatchObject({ answer: 'extend' });
  });

  it('sends at once when the approval is about to expire', async () => {
    const harness = createHarness({ target: 'web', params: 'live=off' });
    setDataLayerForTests(harness.layer);
    const id = fixtureId('apr', 'soon');
    rememberApprovals([
      {
        id,
        expiresAt: new Date(Date.now() + 2_000).toISOString(),
        options: ['allow-once', 'deny'],
      },
    ]);
    store().seed([item(id, 'decision')]);
    store().decide(id, 'approve');
    await vi.advanceTimersByTimeAsync(50);
    expect(harness.callsTo('approvals.answer')).toHaveLength(1);
  });
});
