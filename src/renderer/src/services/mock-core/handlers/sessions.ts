import type { Agent } from '@koda/contracts/entities/agent';
import type { SessionCursor } from '@koda/contracts/entities/message';
import type { SessionView } from '@koda/contracts/entities/session';
import { slashCommands } from '../../../mocks/chat';
import { fail, optionalKey, record, result, str } from '../kernel';
import { sessionEvents } from '../simulator/events-stream';
import { replyFor } from '../simulator/replies';
import { isTerminal } from '../simulator/runs';
import type { ConversationLog } from '../simulator/sessions';
import type { MockContext, MockHandlers } from './types';

/**
 * The composer's commands (L07 §3): the web fixtures with the contract's `/name` form. At M3
 * `/compact` is absent (context compaction is M4).
 */
const M3_COMMANDS = new Set(['clear', 'model', 'fork', 'plan', 'export', 'help']);
/**
 * As the Core answers at M3 (L07 §5.10): the six commands every runtime supports, with the
 * message key `chat.slash.<id>` as description (the composer translates by id).
 */
const SLASH_COMMANDS = slashCommands
  .filter((command) => M3_COMMANDS.has(command.id))
  .map((command) => ({
    ...command,
    name: `/${command.name}`,
    description: `chat.slash.${command.id}`,
  }));

function sessionView(ctx: MockContext, log: ConversationLog): SessionView {
  return {
    id: log.sessionId,
    conversationId: log.conversationId as SessionView['conversationId'],
    reason: 'new',
    seed: 'empty',
    status: 'active',
    createdAt: log.createdAt,
    closedAt: null,
    messageCount: log.messages.length,
    syncState: null,
    notEnforced: [],
  };
}

/** Agents named in `bringIn` join the conversation with a notice line (L06 §3.2). */
function bringIn(ctx: MockContext, log: ConversationLog, ids: unknown): void {
  if (!Array.isArray(ids)) return;
  const conversation = ctx.state.conversation(log.conversationId);
  const joined: Agent['id'][] = [];
  for (const id of ids) {
    const agent = ctx.state.agent(String(id));
    if (conversation.agentIds.includes(agent.id) || joined.includes(agent.id)) continue;
    joined.push(agent.id);
    ctx.sim.sessions.append(log, 'member.joined', { agentId: agent.id, via: 'mention' }, null);
    ctx.sim.sessions.addMessage(log, { kind: 'system' }, [], {
      notice: { kind: 'agent-joined', agentId: agent.id },
    });
  }
  if (joined.length > 0)
    ctx.state.putConversation({ ...conversation, agentIds: [...conversation.agentIds, ...joined] });
}

function send(input: Record<string, unknown>, ctx: MockContext) {
  const conversation = ctx.state.conversation(str(input, 'conversationId'));
  if (conversation.status === 'archived') fail('conversation.read_only', conversation.id);
  const text = str(input, 'text');
  const uploads = Array.isArray(input.uploadIds) ? input.uploadIds : [];
  if (uploads.length > 0) fail('upload.not_found', String(uploads[0]));
  if (text.trim() === '') fail('message.empty');
  if (ctx.sim.runs.killSwitch) fail('guardrail.killed');
  const log = ctx.sim.sessions.log(conversation.id);
  bringIn(ctx, log, input.bringIn);
  const current = ctx.state.conversation(conversation.id);
  const members = ctx.state.agents.filter((agent) => agent.state !== 'archived');
  const reply = replyFor(current, members, text);
  if (!reply) fail('agent.no_lead', conversation.id);
  if (current.modelId === null && ctx.state.agent(reply.agentId).modelId === null)
    fail('agent.no_model', reply.agentId);
  if (log.runs.filter((run) => run.state === 'queued').length >= 20) fail('queue.full');
  const replyToId = typeof input.replyToId === 'string' ? input.replyToId : undefined;
  if (replyToId) ctx.sim.sessions.find(replyToId);
  const message = ctx.sim.sessions.addMessage(
    log,
    { kind: 'user' },
    [{ type: 'text', markdown: text }],
    replyToId ? { replyToId: replyToId as `msg_${string}` } : {},
  );
  // A new message also continues a queue paused after a failure (L06 §5.3 rule 4).
  ctx.state.putConversation({
    ...ctx.state.conversation(conversation.id),
    queueState: 'open',
    preview: text.slice(0, 140),
    lastMessageId: message.id,
    lastMessageAt: message.createdAt,
  });
  const busy = log.runs.some((run) => !isTerminal(run));
  const run = ctx.sim.runs.enqueue(log, reply, { inputMessageId: message.id });
  const disposition =
    run.state !== 'queued' || !busy
      ? 'started'
      : input.delivery === 'steer'
        ? 'queued_no_steer'
        : 'queued';
  return result({ messageId: message.id, runId: run.id, disposition }, ctx.kernel.head);
}

/** `/clear`: a new session; the transcript stays readable (L06 §3.2, L07 §5.13). */
function clear(input: Record<string, unknown>, ctx: MockContext) {
  const log = ctx.sim.sessions.log(str(input, 'conversationId'));
  if (log.runs.some((run) => !isTerminal(run))) fail('conversation.busy', log.conversationId);
  const from = log.sessionId;
  const next = ctx.kernel.newId('ses');
  log.closed = [
    ...(log.closed ?? []),
    {
      id: from,
      createdAt: log.createdAt,
      closedAt: ctx.kernel.iso(),
      messageCount: log.messages.length,
    },
  ];
  ctx.sim.sessions.append(log, 'context.cleared', { newSessionId: next }, null);
  log.sessionId = next;
  log.events = [];
  ctx.sim.sessions.publish(log, {
    kind: 'session.switched',
    fromSessionId: from,
    toSessionId: next,
    reason: 'clear',
  });
  ctx.sim.sessions.append(log, 'session.opened', { reason: 'clear', seed: 'empty' }, null);
  ctx.sim.sessions.addMessage(log, { kind: 'system' }, [], {
    notice: { kind: 'run', key: 'run.notice.context_cleared' },
  });
  return result({ sessionId: next }, ctx.sim.sessions.touch(log));
}

export const sessionHandlers: MockHandlers = {
  'sessions.list': (input, ctx) => {
    const log = ctx.sim.sessions.log(str(input, 'conversationId'));
    const closed: SessionView[] = (log.closed ?? []).map((session) => ({
      ...sessionView(ctx, log),
      ...session,
      status: 'closed',
    }));
    return [sessionView(ctx, log), ...closed.reverse()];
  },
  'sessions.send': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'sessions.send', () => send(input, ctx)),
  'sessions.clear': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'sessions.clear', () => clear(input, ctx)),
  'sessions.events': (input, ctx) => {
    const conversationId = str(input, 'conversationId');
    // Fails `conversation.not_found` before the stream opens.
    ctx.sim.sessions.log(conversationId);
    const after = input.after === undefined ? undefined : (record(input.after) as SessionCursor);
    return sessionEvents(
      ctx.sim.sessions,
      ctx.sim.approvals,
      ctx.kernel.timers,
      conversationId,
      after,
      ctx.signal,
    );
  },
  'chat.slashCommands': (input, ctx) => {
    ctx.state.conversation(str(input, 'conversationId'));
    return SLASH_COMMANDS;
  },
};
