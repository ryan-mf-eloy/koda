import type { Conversation } from '@koda/contracts/entities/conversation';
import { fail, optionalKey, result, str } from '../kernel';
import { newConversation } from '../seed';
import { conversationPage } from './lists';
import type { MockContext, MockHandlers } from './types';

const UPDATABLE = [
  'title',
  'tag',
  'pinned',
  'muted',
  'modelId',
  'providerConnectionId',
  'effort',
  'permissionMode',
  'autoCompact',
] as const;

function create(input: Record<string, unknown>, ctx: MockContext) {
  if (input.kind !== 'dm') fail('conversation.kind_unsupported', String(input.kind));
  const agentIds = Array.isArray(input.agentIds) ? input.agentIds.map(String) : [];
  const [agentId] = agentIds;
  if (agentIds.length !== 1 || agentId === undefined)
    fail('rpc.invalid_input', 'a dm has one agent');
  const agent = ctx.state.agent(agentId);
  // A DM is unique per agent (L06 §4.1): creating it again returns the existing one.
  const existing = [...ctx.state.conversations.values()].find(
    (row) => row.kind === 'dm' && row.agentIds[0] === agent.id,
  );
  if (existing) return result(existing, ctx.kernel.head);
  const id = ctx.kernel.newId('cnv');
  const conversation = newConversation(id, ctx.kernel.iso(), {
    title: typeof input.title === 'string' ? input.title : agent.name,
    titleSource: typeof input.title === 'string' ? 'user' : 'derived',
    agentIds: [agent.id],
    leadAgentId: agent.id,
  });
  const seq = ctx.state.putConversation(conversation, true);
  return result(ctx.state.conversation(id), seq);
}

function update(input: Record<string, unknown>, ctx: MockContext) {
  const conversation = ctx.state.conversation(str(input, 'id'));
  const next: Record<string, unknown> = { ...conversation };
  let changed = false;
  for (const key of UPDATABLE) {
    if (input[key] === undefined) continue;
    next[key] = input[key];
    changed = true;
  }
  if (!changed) fail('rpc.invalid_input', 'nothing to update');
  if (typeof input.title === 'string') next.titleSource = 'user';
  const seq = ctx.state.putConversation(next as Conversation);
  return result(ctx.state.conversation(conversation.id), seq);
}

type Status = Conversation['status'];

function move(path: string, from: readonly Status[], to: Status) {
  return (input: Record<string, unknown>, ctx: MockContext) =>
    ctx.kernel.once(optionalKey(input), path, () => {
      const conversation = ctx.state.conversation(str(input, 'id'));
      if (to === 'finished' && conversation.kind === 'dm')
        fail('conversation.kind_unsupported', 'dm');
      if (!from.includes(conversation.status))
        fail('rpc.invalid_input', `${conversation.status} → ${to}`);
      const at = ctx.kernel.iso();
      const seq = ctx.state.putConversation({
        ...conversation,
        status: to,
        finishedAt: to === 'finished' ? at : to === 'active' ? null : conversation.finishedAt,
        archivedAt: to === 'archived' ? at : to === 'active' ? null : conversation.archivedAt,
      });
      return result(ctx.state.conversation(conversation.id), seq);
    });
}

function setUnread(path: string, unread: (row: Conversation) => number) {
  return (input: Record<string, unknown>, ctx: MockContext) =>
    ctx.kernel.once(optionalKey(input), path, () => {
      const conversation = ctx.state.conversation(str(input, 'id'));
      const value = unread(conversation);
      const seq = ctx.state.putConversation({ ...conversation, unread: value });
      return result({ unread: value }, seq);
    });
}

export const conversationHandlers: MockHandlers = {
  'conversations.list': (input, ctx) => conversationPage(ctx, input),
  'conversations.get': (input, ctx) => ({
    conversation: ctx.state.conversation(str(input, 'id')),
    runs: [],
  }),
  'conversations.create': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'conversations.create', () => create(input, ctx)),
  'conversations.update': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'conversations.update', () => update(input, ctx)),
  'conversations.markRead': setUnread('conversations.markRead', () => 0),
  'conversations.markUnread': setUnread('conversations.markUnread', (row) =>
    Math.max(1, row.unread),
  ),
  'conversations.finish': move('conversations.finish', ['active'], 'finished'),
  'conversations.archive': move('conversations.archive', ['active', 'finished'], 'archived'),
  'conversations.reopen': move('conversations.reopen', ['finished', 'archived'], 'active'),
  'conversations.delete': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'conversations.delete', () => {
      const conversation = ctx.state.conversation(str(input, 'id'));
      ctx.state.conversations.delete(conversation.id);
      return result({ ok: true }, ctx.kernel.change('conversations', conversation.id, 'delete'));
    }),
};
