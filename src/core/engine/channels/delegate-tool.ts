import type { Principal } from '@koda/contracts/principal';
import type { ToolCtx, ToolResult, WorkTool } from '../../tools';
import type { WriteTx } from '../../db';
import { KodaError } from '../../kernel';
import type { WorkRuns } from '../queue/ports';
import type { EngineCtx } from '../runs/context';
import { readRun, requireRun, type RunRow } from '../runs/rows';
import type { Controls } from './controls';
import { lenderOf } from './lender';
import { isMember } from './member-rows';
import { parseMentions } from './mentions';
import type { ChannelsDeps, WorkerRow } from './ports';
import { homeOf } from './route';
import { instructionText, startWorker } from './start';
import { callerOf, messageOf } from './tool-context';
import { finalMessage, isFinal, requestOfRun, requireWorker } from './worker-rows';
import type { WorkerStates } from './worker-state';

/**
 * `delegate` (L19 §3.3, §5.4): starts a worker and waits for it. The worker is in the database, so
 * a caller that is started again finds the one it already asked for.
 */

type Input = Parameters<WorkTool<'delegate'>['execute']>[0];

export interface DelegateDeps {
  ctx: EngineCtx;
  work: WorkRuns;
  deps: ChannelsDeps;
  states: WorkerStates;
  controls: Controls;
}

export function createDelegateTool(d: DelegateDeps): WorkTool<'delegate'> {
  const { ctx, deps } = d;

  function requireTarget(tx: WriteTx, run: RunRow, agentId: string): void {
    const agent = ctx.agents.get(agentId);
    const refused = new KodaError('worker.target_not_allowed', { params: { agentId } });
    if (!agent || agent.state === 'archived') throw refused;
    if (isMember(tx, homeOf(tx, run.conversation_id), agentId)) return;
    const prompt = run.automation_run_id
      ? (deps.automationPrompt?.(run.automation_run_id) ?? null)
      : null;
    const named = prompt === null ? [] : parseMentions(prompt, (h) => ctx.agents.find(h)).agents;
    if (!named.some((a) => a.id === agentId)) throw refused;
  }

  function requireModel(run: RunRow, model: string): void {
    if (model !== run.model_id && !deps.isReachable?.(run.model_id, model, run.agent_id))
      throw new KodaError('worker.model_not_allowed', { params: { model } });
  }

  /** The worker of an identical call that was cut off before it could return the result (§6). */
  function orphan(tx: WriteTx, run: RunRow, input: Input): WorkerRow | undefined {
    const row = tx.conn
      .prepare(
        `select w.* from workers w
           join runs p on p.id = w.parent_run_id
           join runs f on f.id = w.worker_id
           join tool_calls t on f.start_key = 'delegate:' || t.step_id
          where p.session_id = @session and w.origin = 'delegate' and w.detached = 0
            and w.agent_id is @agent and w.instruction = @instruction and w.state <> 'cancelled'
            and t.status in ('failed', 'cancelled', 'unknown') and t.resolution is null
            and not exists (select 1 from tool_calls later
                             where later.run_id in (select id from runs where session_id = @session)
                               and later.tool_name = 'delegate' and later.status = 'done'
                               and later.requested_at > t.requested_at)
          order by p.rowid desc, t.requested_at desc limit 1`,
      )
      .get({
        session: run.session_id,
        agent: input.agent_id ?? null,
        instruction: instructionText(input.instruction),
      }) as WorkerRow | undefined;
    if (!row) return undefined;
    // From here on this run waits for it, stops it and lends to it.
    tx.conn
      .prepare('update workers set parent_run_id = ? where run_id = ?')
      .run(run.id, row.run_id);
    tx.conn
      .prepare('update runs set parent_run_id = ?, lender_run_id = ? where id = ?')
      .run(run.id, lenderOf(tx, run, requireRun(tx, row.run_id).agent_id), row.run_id);
    return { ...row, parent_run_id: run.id };
  }

  function start(input: Input, call: ToolCtx): WorkerRow {
    return ctx.db.write((tx) => {
      const run = callerOf(tx, call);
      if (run.instruction_source === 'external') throw new KodaError('tool.unavailable');
      const known = orphan(tx, run, input);
      if (known) return known;
      const limits = deps.limits();
      if (run.depth + 1 > limits.maxDepth)
        throw new KodaError('worker.depth_limit', { params: { max: limits.maxDepth } });
      const calls = tx.conn
        .prepare(
          `select count(*) from runs where parent_run_id = ? and start_key like 'delegate:%'`,
        )
        .pluck()
        .get(run.id) as number;
      if (calls >= limits.delegatesPerRun)
        throw new KodaError('worker.delegate_limit', { params: { max: limits.delegatesPerRun } });
      if (input.agent_id) requireTarget(tx, run, input.agent_id);
      // An agent runs on its own model, so `model` means nothing for it.
      else if (input.model) requireModel(run, input.model);
      const messageId = messageOf(tx, run.id);
      return startWorker(ctx, d.work, deps, tx, {
        caller: run,
        origin: 'delegate',
        agentId: input.agent_id ?? null,
        instruction: input.instruction,
        label: input.label,
        ...(input.agent_id ? {} : { model: input.model }),
        requestId: requestOfRun(tx, run)?.id ?? null,
        synthesize: false,
        key: `delegate:${call.stepId}`,
        card: messageId ? { messageId, stepId: call.stepId } : null,
      });
    });
  }

  /** A reassigned worker goes on as another one, and the caller waits for that one. */
  const heir = (workerId: string): string | undefined =>
    ctx.db.conn
      .prepare('select id from runs where start_key = ?')
      .pluck()
      .get(`reassign:${workerId}`) as string | undefined;

  function resultOf(worker: WorkerRow, call: ToolCtx): ToolResult {
    const taint = ctx.taint.state?.(worker.session_id) ?? 'clean';
    if (taint === 'exposed')
      ctx.db.write((tx) => ctx.taint.seed(worker.session_id, call.sessionId, tx));
    if (worker.state !== 'finished')
      return {
        isError: true,
        output: { session_id: worker.session_id, state: worker.state, error: worker.summary },
      };
    const result = finalMessage(ctx.db, worker.run_id)?.text ?? '';
    const output = { session_id: worker.session_id, result };
    if (taint === 'tainted') return { output, untrusted: { source: 'delegate', origin: null } };
    return {
      output,
      text: `session_id: ${worker.session_id}\n${deps.wrap(`worker:${worker.worker_id}`, result)}`,
    };
  }

  const aborted = (signal: AbortSignal) =>
    new Promise<void>((resolve) => {
      if (signal.aborted) resolve();
      else signal.addEventListener('abort', () => resolve(), { once: true });
    });

  return {
    available: (c) => !c.runId || readRun(ctx.db, c.runId)?.instruction_source !== 'external',
    async execute(input, call) {
      let worker = start(input, call);
      const stop = aborted(call.signal);
      for (;;) {
        const ended = d.states.ended(worker.worker_id);
        worker = requireWorker(ctx.db, worker.worker_id);
        if (isFinal(worker)) {
          const next = worker.state === 'cancelled' ? heir(worker.worker_id) : undefined;
          if (!next) return resultOf(worker, call);
          worker = requireWorker(ctx.db, next);
          continue;
        }
        await Promise.race([ended, stop]);
        if (!call.signal.aborted) continue;
        // The wait is over for good only when it took too long. Otherwise the caller goes on later.
        if (call.signal.reason === 'timeout') {
          const caller = readRun(ctx.db, call.runId);
          ctx.db.write((tx) => {
            const current = requireWorker(tx, worker.worker_id);
            if (!isFinal(current))
              d.controls.cancelTree(tx, current, `agent:${caller?.agent_id ?? ''}` as Principal);
          });
        }
        throw new KodaError('context.cancelled');
      }
    },
  };
}
