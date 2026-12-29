import type { MessageBlockEntity } from '@koda/contracts/entities/message-blocks';
import type { Principal } from '@koda/contracts/principal';
import type { AvailabilityCtx, WorkTools } from '../../tools';
import type { WriteTx } from '../../db';
import { KodaError } from '../../kernel';
import type { WorkRuns } from '../queue/ports';
import type { EngineCtx } from '../runs/context';
import { readRun, type RunRow } from '../runs/rows';
import type { Controls } from './controls';
import { isMember } from './member-rows';
import type { ChannelsDeps, RequestRow, WorkerRow } from './ports';
import type { Requests } from './requests';
import { directWorker, inheritedDirect, startWorker } from './start';
import { assignedWorker, callerOf, leadCall, messageOf } from './tool-context';
import { isFinal, requireWorker } from './worker-rows';
import type { WorkerStates } from './worker-state';

/** `channel_*` (L19 §3.3, §5.2). Each effect commits as one transaction with its card. */

export interface ChannelToolDeps {
  ctx: EngineCtx;
  work: WorkRuns;
  deps: ChannelsDeps;
  states: WorkerStates;
  requests: Requests;
  controls: Controls;
  /** Posts as the agent of the run; refuses when the conversation takes no message. */
  say(
    tx: WriteTx,
    input: { conversationId: string; agentId: string; runId: string; sessionId: string },
    blocks: readonly MessageBlockEntity[],
  ): void;
}

type ChannelTools = Required<
  Pick<
    WorkTools,
    'channel_assign' | 'channel_transfer' | 'channel_reply' | 'channel_result' | 'channel_cancel'
  >
>;

export function createChannelTools(d: ChannelToolDeps): ChannelTools {
  const { ctx, deps } = d;
  /** One transaction. A refusal rejects, as every executor does. */
  const commit = <T>(run: (tx: WriteTx) => T) =>
    new Promise<{ output: T }>((resolve) => resolve({ output: ctx.db.write(run) }));
  const isLead = (c: AvailabilityCtx) => !!c.runId && leadCall(ctx.db, c.runId) !== undefined;
  /** Words from outside give nobody work: the worker would take them for an agent's (L09 §5.6.1). */
  const mayGive = (c: AvailabilityCtx) =>
    isLead(c) && !!c.runId && readRun(ctx.db, c.runId)?.instruction_source !== 'external';
  const isWorker = (c: AvailabilityCtx) =>
    !!c.runId && assignedWorker(ctx.db, c.runId) !== undefined;

  const requireLead = (tx: WriteTx, runId: string) => {
    const call = leadCall(tx, runId);
    if (!call) throw new KodaError('tool.unavailable');
    if (call.request.state !== 'open') throw new KodaError('worker.not_active');
    return call;
  };
  const requireGiver = (tx: WriteTx, run: RunRow) => {
    if (run.instruction_source === 'external') throw new KodaError('tool.unavailable');
    return requireLead(tx, run.id);
  };
  const requireMember = (tx: WriteTx, conversationId: string, agentId: string) => {
    const agent = ctx.agents.get(agentId);
    if (!agent || agent.state === 'archived' || !isMember(tx, conversationId, agentId))
      throw new KodaError('channel.not_member', { params: { agentId } });
    return agent;
  };

  /**
   * With a second assignment the lead has something to put together, so the first one comes back
   * to it as well, unless the lead said otherwise (§5.2).
   */
  const synthesizeFirst = (tx: WriteTx, request: RequestRow) =>
    tx.conn
      .prepare(
        `update workers set synthesize = 1 where request_id = ? and origin = 'channel_assign'
            and synthesize = 0 and run_id in (
              select r.id from runs r join tool_calls t on r.start_key = 'assign:' || t.step_id
               where json_extract(t.args_json, '$.synthesize') is null)`,
      )
      .run(request.id);

  return {
    channel_assign: {
      available: mayGive,
      execute: (input, call) =>
        commit((tx) => {
          const run = callerOf(tx, call);
          const { request } = requireGiver(tx, run);
          const limits = deps.limits();
          requireMember(tx, run.conversation_id, input.agentId);
          if (run.depth + 1 > limits.maxDepth)
            throw new KodaError('worker.depth_limit', { params: { max: limits.maxDepth } });
          if (request.auto_assignments >= limits.assignmentsPerRequest)
            throw new KodaError('channel.assign_limit', {
              params: { max: limits.assignmentsPerRequest },
            });
          const others = request.auto_assignments > 0;
          tx.conn
            .prepare(
              'update channel_requests set auto_assignments = auto_assignments + 1 where id = ?',
            )
            .run(request.id);
          if (others) synthesizeFirst(tx, request);
          const messageId = messageOf(tx, run.id);
          const worker = startWorker(ctx, d.work, deps, tx, {
            caller: run,
            origin: 'channel_assign',
            agentId: input.agentId,
            instruction: input.instruction,
            requestId: request.id,
            synthesize: input.synthesize ?? others,
            key: `assign:${call.stepId}`,
            card: messageId ? { messageId, stepId: call.stepId } : null,
          });
          return { workerId: worker.worker_id, state: worker.state };
        }),
    },

    channel_transfer: {
      available: mayGive,
      execute: (input, call) =>
        commit((tx) => {
          const run = callerOf(tx, call);
          const { request } = requireGiver(tx, run);
          const agent = requireMember(tx, run.conversation_id, input.agentId);
          if (agent.id === run.agent_id)
            throw new KodaError('channel.not_member', { params: { agentId: agent.id } });
          if (request.transferred === 1)
            throw new KodaError('channel.assign_limit', { params: { max: 1 } });
          const started = d.work.start(tx, {
            ...inheritedDirect(run),
            agentId: agent.id,
            conversationId: run.conversation_id,
            session: 'active',
            taint: [],
            message: { author: { kind: 'system' }, blocks: [] },
            idempotencyKey: `transfer:${request.id}`,
          });
          if (started.status === 'refused')
            throw new KodaError(started.code, started.params ? { params: started.params } : {});
          directWorker(tx, started.runId, {
            requestId: request.id,
            name: agent.name,
            instruction: input.note,
          });
          tx.conn
            .prepare('update channel_requests set transferred = 1 where id = ?')
            .run(request.id);
          return { workerId: started.runId, transferred: true };
        }),
    },

    channel_reply: {
      available: (c) => isLead(c) || isWorker(c),
      execute: (input, call) =>
        commit((tx) => {
          const run = callerOf(tx, call);
          const worker = active(assignedWorker(tx, run.id));
          if (!worker) requireLead(tx, run.id);
          const conversationId = worker?.conversation_id ?? run.conversation_id;
          d.say(
            tx,
            { conversationId, agentId: run.agent_id, runId: run.id, sessionId: run.session_id },
            [{ type: 'text', markdown: input.markdown }],
          );
          if (worker)
            d.states.set(tx, worker, {
              state: worker.state,
              card: 'update',
              summary: input.markdown,
            });
          return { posted: true };
        }),
    },

    channel_result: {
      available: isWorker,
      execute: (input, call) =>
        commit((tx) => {
          const run = callerOf(tx, call);
          const worker = active(assignedWorker(tx, run.id));
          if (!worker) throw new KodaError('tool.unavailable');
          d.say(
            tx,
            {
              conversationId: worker.conversation_id,
              agentId: run.agent_id,
              runId: run.id,
              sessionId: run.session_id,
            },
            [{ type: 'text', markdown: input.markdown }, ...(input.blocks ?? [])],
          );
          d.states.set(tx, worker, {
            state: 'finished',
            card: 'finished',
            summary: input.markdown,
          });
          if (worker.request_id) d.requests.evaluate(tx, worker.request_id);
          return { posted: true, finished: true };
        }),
    },

    channel_cancel: {
      available: isLead,
      execute: (input, call) =>
        commit((tx) => {
          const run = callerOf(tx, call);
          const { request } = requireLead(tx, run.id);
          const worker = requireWorker(tx, input.workerId);
          if (worker.request_id !== request.id || worker.run_id === run.id)
            throw new KodaError('rpc.not_found');
          if (isFinal(worker)) throw new KodaError('worker.final');
          d.states.set(tx, worker, { state: worker.state, summary: input.reason });
          d.controls.cancelTree(tx, worker, `agent:${run.agent_id}` as Principal);
          return { cancelled: true };
        }),
    },
  };
}

function active(worker: WorkerRow | undefined): WorkerRow | undefined {
  if (worker && isFinal(worker)) throw new KodaError('worker.final');
  return worker;
}
