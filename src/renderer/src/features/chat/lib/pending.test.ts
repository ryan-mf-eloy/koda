import type { Message, MessageBlock } from '@/domain';
import { pendingRequests } from './pending';

const decision = (resolvedOptionId?: string): MessageBlock => ({
  type: 'decision',
  id: 'd',
  title: 'Ship?',
  options: [{ id: 'yes', label: 'Yes' }],
  resolvedOptionId,
});
const form = (submitted?: boolean): MessageBlock => ({
  type: 'form',
  id: 'f',
  title: 'Details',
  fields: [],
  submitLabel: 'Send',
  submitted,
});

const message = (id: string, blocks: MessageBlock[], extra: Partial<Message> = {}): Message => ({
  id,
  conversationId: 'c',
  author: { kind: 'agent', agentId: 'nova' },
  createdAt: new Date().toISOString(),
  blocks,
  ...extra,
});

describe('pendingRequests', () => {
  it('lists unanswered decisions and unsubmitted forms in order', () => {
    const result = pendingRequests([
      message('a', [{ type: 'text', markdown: 'hi' }, decision()]),
      message('b', [decision('yes'), form()]),
      message('c', [form(true)]),
    ]);
    expect(result.map((r) => r.key)).toEqual(['a:1', 'b:1']);
    expect(result[0]?.agentId).toBe('nova');
  });

  it('ignores messages that are still streaming', () => {
    expect(pendingRequests([message('a', [decision()], { streaming: true })])).toEqual([]);
  });
});
