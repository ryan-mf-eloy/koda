import type { RunView } from '@koda/contracts/entities/session';
import { fail, optionalKey, result, str } from '../kernel';
import { liveFacts } from '../simulator/events-stream';
import { replyFor } from '../simulator/replies';
import { isTerminal } from '../simulator/runs';
import type { MockContext, MockHandlers } from './types';

const ok = { ok: true } as const;

function byRun(path: string, run: (runId: string, ctx: MockContext) => unknown) {
  return (input: Record<string, unknown>, ctx: MockContext) =>
    ctx.kernel.once(optionalKey(input), path, () => {
      const value = run(str(input, 'runId'), ctx);
      return result(value, ctx.kernel.head);
    });
}

/** `runs.stop` by run, or the conversation's head run (L06 §3.2). */
function stop(input: Record<string, unknown>, ctx: MockContext) {
  if (typeof input.runId === 'string') {
    // An idle worker of the web demo (no transcript) rests; a real run is cancelled.
    if (!ctx.sim.ambient.stop(input.runId)) ctx.sim.runs.stop(input.runId);
    return result(ok, ctx.kernel.head);
  }
  const log = ctx.sim.sessions.log(str(input, 'conversationId'));
  const head = ctx.sim.runs.head(log);
  if (head) ctx.sim.runs.stop(head.id);
  return result(ok, ctx.kernel.head);
}

/** `runs.retry`: the input message of the run (or the message) is answered again. */
function retry(input: Record<string, unknown>, ctx: MockContext) {
  // The Undo of stopping an idle worker: it goes back to work.
  if (typeof input.runId === 'string' && ctx.sim.ambient.resume(input.runId))
    return result({ runId: input.runId as RunView['id'], rewound: false }, ctx.kernel.head);
  const original =
    typeof input.runId === 'string'
      ? ctx.sim.sessions.run(input.runId)
      : (() => {
          const { log, stored } = ctx.sim.sessions.find(str(input, 'messageId'));
          const run = log.runs.find(
            (row) =>
              row.inputMessageId === stored.message.id ||
              row.steps.some((step) => step.messageId === stored.message.id),
          );
          if (!run) fail('message.not_retryable', stored.message.id);
          return { log, run };
        })();
  const { log, run } = original;
  const inputId = run.inputMessageId;
  const prompt = inputId ? ctx.sim.sessions.find(inputId).stored.message : undefined;
  const text = prompt?.blocks.find((block) => block.type === 'text');
  const conversation = ctx.state.conversation(log.conversationId);
  const reply = replyFor(
    conversation,
    ctx.state.agents,
    text?.type === 'text' ? text.markdown : '',
  );
  if (!reply) fail('message.not_retryable', run.id);
  const next = ctx.sim.runs.enqueue(
    log,
    { ...reply, agentId: run.agentId },
    { inputMessageId: inputId, retryOf: run.id },
  );
  return result({ runId: next.id, rewound: false }, ctx.kernel.head);
}

export const runHandlers: MockHandlers = {
  'runs.get': (input, ctx) => ctx.sim.sessions.run(str(input, 'id')).run,
  'runs.listActive': (input, ctx) => ({
    items: ctx.sim.runs
      .active()
      .filter((run) => input.agentId === undefined || run.agentId === input.agentId)
      .slice(0, 100),
    nextCursor: null,
  }),
  'runs.liveFacts': (input, ctx) => {
    const agentId = str(input, 'agentId');
    return ctx.sim.sessions
      .all()
      .flatMap((log) =>
        log.runs
          .filter((run) => run.agentId === agentId && !isTerminal(run))
          .map((run) => liveFacts(log, run, ctx.sim.approvals)),
      )
      .slice(0, 200);
  },
  'runs.stop': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'runs.stop', () => stop(input, ctx)),
  'runs.pause': byRun('runs.pause', (runId, ctx) => ctx.sim.runs.pause(runId)),
  'runs.resume': byRun('runs.resume', (runId, ctx) => ctx.sim.runs.resume(runId)),
  'runs.promote': byRun('runs.promote', (runId, ctx) => ctx.sim.runs.promote(runId)),
  'runs.removeQueued': byRun('runs.removeQueued', (runId, ctx) => {
    ctx.sim.runs.removeQueued(runId);
    return ok;
  }),
  'runs.retry': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'runs.retry', () => retry(input, ctx)),
  'queue.continue': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'queue.continue', () => {
      const conversation = ctx.state.conversation(str(input, 'conversationId'));
      const log = ctx.sim.sessions.log(conversation.id);
      ctx.state.putConversation({ ...conversation, queueState: 'open' });
      ctx.sim.sessions.append(log, 'queue.continued', {}, null);
      ctx.sim.runs.dispatch(log);
      return result(ok, ctx.sim.sessions.touch(log));
    }),
};
