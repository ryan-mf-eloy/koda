import type { Agent } from '@koda/contracts/entities/agent';
import type { InputOf } from '../../procedures';
import type { SessionCursor } from '@koda/contracts/entities/message';
import { inspectAttachments, sendBody } from '../context/voice';
import { skillCommands } from '../context/skills';
import { conversationModel } from '../context/usage';
import { fail, optionalKey, record, result, str } from '../kernel';
import { sessionEvents } from '../simulator/events-stream';
import { directiveFor } from '../simulator/directives';
import { replyFor } from '../simulator/replies';
import { isTerminal, QUEUE_MAX } from '../simulator/runs';
import type { ConversationLog } from '../simulator/sessions';
import { rewind } from './branches';
import { sessionView, switchSession } from './history';
import type { MockContext, MockHandlers } from './types';

const COMMANDS = ['clear', 'compact', 'remember', 'model', 'fork', 'plan', 'export', 'help'];
const reserved = new Set([...COMMANDS, 'review', 'task'].map((name) => '/' + name));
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

function prepareSend(input: Record<string, unknown>, ctx: MockContext) {
  const conversation = ctx.state.conversation(str(input, 'conversationId'));
  if (conversation.origin === 'import') fail('conversation.read_only', conversation.id);
  const text = str(input, 'text');
  const uploads = Array.isArray(input.uploadIds) ? input.uploadIds : [];
  const refs = inspectAttachments(ctx.state, uploads);
  const waveforms = input.waveforms as InputOf<'sessions.send'>['waveforms'];
  if (
    waveforms?.some(
      (w) => !refs.find((file) => file.uploadId === w.uploadId)?.mime.startsWith('audio/'),
    )
  )
    fail('rpc.invalid_input');
  if (!refs.length && text.trim() === '') fail('message.empty');
  if (ctx.sim.runs.killSwitch) fail('guardrail.killed');
  const log = ctx.sim.sessions.log(conversation.id);
  bringIn(ctx, log, input.bringIn);
  const current = ctx.state.conversation(conversation.id);
  const members = ctx.state.agents.filter((agent) => agent.state !== 'archived');
  const reply = replyFor(current, members, text);
  if (!reply) fail('agent.no_lead', conversation.id);
  if (current.modelId === null && ctx.state.agent(reply.agentId).modelId === null)
    fail('agent.no_model', reply.agentId);
  if (log.runs.filter((run) => run.state === 'queued').length >= QUEUE_MAX) fail('queue.full');
  const replyToId = typeof input.replyToId === 'string' ? input.replyToId : undefined;
  if (replyToId) ctx.sim.sessions.find(replyToId);
  return { log, text, refs, conversation, reply, replyToId, waveforms };
}
export function send(input: Record<string, unknown>, ctx: MockContext, rewindTo?: string) {
  const { log, text, refs, conversation, reply, replyToId, waveforms } = prepareSend(input, ctx);
  // An earlier retry must pass all send checks before changing the visible branch.
  if (!rewindTo) {
    const directive = directiveFor(text);
    if (directive) reply.directive = directive;
  }
  if (rewindTo)
    rewind({ conversationId: conversation.id, toMessageId: rewindTo, files: 'keep' }, ctx);
  const { blocks, extra } = sendBody(ctx.state, refs, text, replyToId, waveforms);
  const message = ctx.sim.sessions.addMessage(log, { kind: 'user' }, blocks, extra);
  for (const file of refs) ctx.state.files.claim(file.uploadId, message.id);
  // A new message also continues a queue paused after a failure (L06 §5.3 rule 4).
  ctx.state.putConversation({
    ...ctx.state.conversation(conversation.id),
    status: 'active',
    archivedAt: null,
    finishedAt: null,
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
  const next = switchSession(ctx, log);
  ctx.sim.sessions.addMessage(log, { kind: 'system' }, [], {
    notice: { kind: 'run', key: 'run.notice.context_cleared' },
  });
  return result({ sessionId: next }, ctx.sim.sessions.touch(log));
}

export const sessionHandlers: MockHandlers = {
  'sessions.list': (input, ctx) => {
    const log = ctx.sim.sessions.log(str(input, 'conversationId'));
    return [...log.closed, sessionView(log)];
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
    return ctx.feed.session(input.streamId, ctx.signal, (signal) =>
      sessionEvents(
        ctx.sim.sessions,
        ctx.sim.approvals,
        ctx.kernel.timers,
        conversationId,
        after,
        signal,
      ),
    );
  },
  'chat.slashCommands': (input, ctx) => {
    const { native, c, agent } = conversationModel(ctx.state, str(input, 'conversationId'));
    const builtins = COMMANDS.filter((id) => native || id !== 'compact').map((id) => ({
      id,
      name: '/' + id,
      description: 'chat.slash.' + id,
    }));
    if (!native || !agent || c.origin === 'import') return builtins;
    const skills = skillCommands(ctx.state, agent.id).filter(
      (command) => !reserved.has(command.name),
    );
    return [...builtins, ...skills];
  },
};
