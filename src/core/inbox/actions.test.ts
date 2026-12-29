import { describe, expect, it } from 'vitest';
import { INBOX_VARIANTS } from '@koda/contracts/entities/inbox';
import { actionsOf, type ActionFacts } from './actions';

const ids = (facts: Partial<ActionFacts>) =>
  actionsOf({
    variant: null,
    title_key: 'inbox.run_failed',
    runtime: 'native',
    message_id: null,
    waiting: 1,
    ...facts,
  }).map(({ id }) => id);

describe('item actions', () => {
  it('L25 AC 28: an expired approval offers Retry on the native runtime only', () => {
    expect(ids({ variant: 'approval-expired' })).toEqual(['retry', 'continue-without', 'stop']);
    for (const runtime of ['claude-cli', 'codex', 'copilot', 'acp', null])
      expect(ids({ variant: 'approval-expired', runtime })).toEqual(['continue-without', 'stop']);
  });

  it('L25 §5.2.1: every variant offers what its table row says', () => {
    expect(
      Object.fromEntries(INBOX_VARIANTS.map((variant) => [variant, ids({ variant })])),
    ).toEqual({
      'approval-expired': ['retry', 'continue-without', 'stop'],
      budget: ['open-budgets', 'stop'],
      'run-failed': ['open'],
      interrupted: ['resume', 'stop'],
      held: ['open', 'stop'],
      'external-runtime': ['review', 'open'],
      'task-push': ['send-all', 'discard-all', 'open'],
      'deferred-write': ['apply', 'discard', 'open'],
      'deferred-worker': ['run-now', 'discard'],
    });
    expect(ids({ variant: 'run-failed', message_id: 'msg_1' })).toEqual(['retry', 'open']);
    expect(ids({ variant: 'held', title_key: 'inbox.run_held.usage-limit' })).toEqual([
      'retry',
      'open',
      'stop',
    ]);
    expect(ids({})).toEqual(['open']);
  });

  it('a settled question only opens', () => {
    for (const variant of ['approval-expired', 'interrupted', 'held', 'task-push'])
      expect(ids({ variant, waiting: 0 })).toEqual(['open']);
  });
});
