import type { ApprovalDetails } from '@koda/contracts/entities/approval';
import { EffortLevelSchema } from '@koda/contracts/entities/common';
import { KodaError, isKodaError, type Logger } from '../../kernel';
import type { EngineCtx } from '../runs/context';
import type { MessageWriter, RunTransitions } from '../runs/ports';
import { modelStep, type RunFacts } from './model-step';
import type { LimitVerdict, RunDriver, RunnerPorts } from './ports';
import { toolSessionLog } from './step-rows';
import { createRunWatch } from './watch';

/**
 * The run driver (L06 §4.1, §5.5 with L05 §5.2; package N). Per step: the step boundary (pause,
 * row 17s), a steer (new agent message, row 15/16), A's loop limits (row 7) and budgets (rows 28,
 * 28a), one model step (assembly, the call, the stream), then the step's tool calls through L08's
 * pipeline (L09 decides, A asks), until the model answers without calls (row 25). A provider
 * failure fails the run (row 26) or holds it `usage-limit` (row 27). Stop, the kill switch and a
 * graceful quit cut the call in flight through the run's signal (§5.5); the driver never writes a
 * transition the command already wrote.
 */

interface Driving {
  ctl: AbortController;
  /** The model step in flight (a steer cuts it, §5.5). */
  stepCtl: AbortController | null;
  messageId: string | null;
  steered: boolean;
  done: Promise<void>;
}

interface RunRow {
  id: string;
  status: string;
  session_id: string;
  conversation_id: string;
  agent_id: string;
  model_id: string;
  effort: string;
  unattended: number;
  root_run_id: string | null;
  parent_run_id: string | null;
  steps_count: number;
}

const NO_DETAILS: ApprovalDetails = { rows: [], external: false, global: false };
const USAGE_LIMIT_CODES: ReadonlySet<string> = new Set([
  'provider.usage_limit',
  'provider.billing',
  'provider.rate_limited',
]);

export interface DriverDeps {
  ctx: EngineCtx;
  transitions: RunTransitions;
  writer: MessageWriter;
  ports: RunnerPorts;
  logger?: Logger | undefined;
}

export function createRunDriver(deps: DriverDeps): RunDriver & {
  /** L08's `ToolSessionLog` over this driver's messages (the pipeline's S side). */
  toolLog: ReturnType<typeof toolSessionLog>;
  /** The run's open agent message (U's blocks go there). */
  messageOf(runId: string): string | null;
  close(): void;
} {
  const { ctx, transitions, writer, ports } = deps;
  const runs = new Map<string, Driving>();
  const watch = createRunWatch(ctx, ports.commits);
  const readRun = ctx.db.conn.prepare(
    `select id, status, session_id, conversation_id, agent_id, model_id, effort, unattended,
       root_run_id, parent_run_id, steps_count from runs where id = ?`,
  );
  const statusOf = (runId: string) =>
    (ctx.db.conn.prepare('select status from runs where id = ?').pluck().get(runId) as
      string | undefined) ?? 'cancelled';
  const toolLog = toolSessionLog(ctx, (runId) => runs.get(runId)?.messageId ?? null);

  const facts = (row: RunRow): RunFacts => {
    const agent = ports.agents.forRun({ agentId: row.agent_id, modelId: row.model_id });
    return {
      runId: row.id,
      rootRunId: row.root_run_id ?? row.id,
      parentRunId: row.parent_run_id,
      sessionId: row.session_id,
      conversationId: row.conversation_id,
      agentId: row.agent_id,
      modelId: row.model_id,
      effort: EffortLevelSchema.safeParse(row.effort).data ?? 'medium',
      unattended: row.unattended === 1,
      maxOutputTokens: agent.maxOutputTokens,
    };
  };

  /** Steer (L06 §5.5): cut the stream, or close the run's open requests (rows 16, 16a). */
  const onSteer = (runId: string) => {
    const st = runs.get(runId);
    if (!st) return;
    st.steered = true;
    st.stepCtl?.abort('steer');
    const status = statusOf(runId);
    if (status === 'running' || status === 'waiting_approval' || status === 'waiting_input') {
      ctx.db.write((tx) => {
        ports.approvals.supersede(runId, tx);
        ports.approvals.cancelInputs(runId, tx);
      });
    }
  };

  /** Raises the run's own approval and waits for its answer; true when the run runs again. */
  async function park(
    st: Driving,
    run: RunFacts,
    kind: 'limit' | 'budget',
    event: 'limit_reached' | 'budget_run',
  ): Promise<boolean> {
    ctx.db.write((tx) => {
      ports.approvals.raise(
        { kind, runId: run.runId, details: NO_DETAILS, messageId: st.messageId },
        tx,
      );
      transitions.apply(run.runId, event, 'system', {}, tx);
    });
    ports.limits.leaveRunning(run.runId);
    const state = await watch.settled(run.runId, st.ctl.signal);
    if (state !== 'running') return false;
    ports.limits.enterRunning(run.runId);
    return true;
  }

  /**
   * L09 §5.11: after a step's calls, one `egress` approval per host the run's commands were
   * refused; the run waits for the answers (allow lets the run reach the host from then on).
   */
  async function askEgress(st: Driving, run: RunFacts): Promise<boolean> {
    const requests = ports.egress?.take(run.runId) ?? [];
    if (requests.length === 0 || statusOf(run.runId) !== 'running') return true;
    ctx.db.write((tx) => {
      for (const request of requests) {
        ports.approvals.raiseEgress({ runId: run.runId, request, messageId: st.messageId }, tx);
      }
      transitions.apply(run.runId, 'approval_requested', 'system', {}, tx);
    });
    ports.limits.leaveRunning(run.runId);
    const state = await watch.settled(run.runId, st.ctl.signal);
    if (state !== 'running') return false;
    ports.limits.enterRunning(run.runId);
    return true;
  }

  /** The run left `running` during its calls (row 6a): wait for the answer; true to go on. */
  async function awaitAnswers(st: Driving, run: RunFacts): Promise<boolean> {
    if (statusOf(run.runId) !== 'waiting_approval') return true;
    ports.limits.leaveRunning(run.runId);
    const state = await watch.settled(run.runId, st.ctl.signal);
    if (state !== 'running') return false;
    await ports.retries?.settled?.(run.runId);
    ports.limits.enterRunning(run.runId);
    return true;
  }

  /** A's limits before a step: true to go on (the run may have waited on a `limit` approval). */
  async function limitsAllow(st: Driving, run: RunFacts, verdict: LimitVerdict) {
    if (verdict.kind === 'ok' || verdict.kind === 'repeated_call') return true;
    if (verdict.kind === 'loop_detected') {
      throw new KodaError('limit.reached', { params: { limit: 'loop_detected' } });
    }
    const resumed = await park(st, run, 'limit', 'limit_reached');
    if (resumed) ports.limits.continued(run.runId, verdict.limit);
    return resumed;
  }

  const newMessage = (st: Driving, run: RunFacts) => {
    st.messageId = writer.startAgentMessage(run.runId, run.agentId);
    return st.messageId;
  };

  /** Completes the run's open message; one S already completed (a stop) is left as it is. */
  const finishMessage = (st: Driving, status: 'complete' | 'stopped' | 'failed' | 'steered') => {
    const id = st.messageId;
    st.messageId = null;
    if (!id || !ctx.db.conn.open) return;
    try {
      writer.complete(id, status);
    } catch (error) {
      if (!isKodaError(error) || error.code !== 'message.not_found') throw error;
    }
  };

  async function loop(st: Driving, run: RunFacts) {
    newMessage(st, run);
    // Row 13: a Retry that allowed an expired call runs it now, then the model sees its result.
    const granted = ports.retries?.takeGrants(run.runId) ?? [];
    if (granted.length > 0) await ports.tools.runStep(granted, st.ctl.signal);
    for (;;) {
      if (st.ctl.signal.aborted) return;
      if (statusOf(run.runId) !== 'running') {
        finishMessage(st, 'complete');
        return;
      }
      // Row 17s: a pause asked for during the last step parks the run here.
      if (transitions.apply(run.runId, 'step_boundary', 'system').to === 'paused') {
        finishMessage(st, 'complete');
        return;
      }
      if (st.steered) {
        st.steered = false;
        finishMessage(st, 'steered');
        newMessage(st, run);
      }
      if (!(await limitsAllow(st, run, ports.limits.step(run.runId)))) {
        finishMessage(st, statusOf(run.runId) === 'cancelled' ? 'stopped' : 'complete');
        return;
      }
      const stepCtl = new AbortController();
      st.stepCtl = stepCtl;
      const messageId = st.messageId ?? newMessage(st, run);
      st.messageId = messageId;
      const outcome = await modelStep({ ctx, writer, ports }, run, messageId, {
        signal: AbortSignal.any([st.ctl.signal, stepCtl.signal]),
        gate: async (estimate) => {
          const verdict = ports.budgets.check({ ...run, ...estimate });
          if (verdict.kind === 'ok') return verdict.maxOutputTokens ?? true;
          if (verdict.kind === 'hold') {
            transitions.apply(run.runId, 'budget_hold', 'system');
            return false;
          }
          return park(st, run, 'budget', 'budget_run');
        },
      });
      st.stepCtl = null;
      if (outcome.kind === 'cut' || outcome.kind === 'gated') {
        if (st.ctl.signal.aborted) return;
        continue;
      }
      if (outcome.kind === 'final') {
        // A steer that arrived with the final answer continues the run (row 15).
        if (st.steered) continue;
        finishMessage(st, 'complete');
        transitions.apply(run.runId, 'final', 'system');
        void ports.titles?.afterFirstReply(run.runId).catch((error: unknown) => {
          deps.logger?.warn('title not generated', { error });
        });
        return;
      }
      const outcomes = await ports.tools.runStep(outcome.calls, st.ctl.signal);
      for (const result of outcomes) {
        const verdict = ports.limits.afterToolCall(run.runId, result.status === 'done');
        if (verdict.kind === 'loop_detected') {
          throw new KodaError('limit.reached', { params: { limit: 'loop_detected' } });
        }
      }
      // Row 6a: a call became `unknown` (its `outcome_unknown` approval is pending). The run
      // waits here; an answer resumes it (row 9) once a `run_again` has run.
      if (!(await awaitAnswers(st, run))) {
        if (st.ctl.signal.aborted) return;
        finishMessage(st, statusOf(run.runId) === 'cancelled' ? 'stopped' : 'complete');
        return;
      }
      if (!(await askEgress(st, run))) {
        if (st.ctl.signal.aborted) return;
        finishMessage(st, statusOf(run.runId) === 'cancelled' ? 'stopped' : 'complete');
        return;
      }
    }
  }

  /** Row 26 (failed) or 27 (held `usage-limit`) after a provider failure. */
  function fail(st: Driving, runId: string, error: unknown) {
    const failure = isKodaError(error)
      ? error
      : new KodaError('core.internal', { detail: 'run driver failed' });
    if (!isKodaError(error)) deps.logger?.error('run driver failed', { runId, error });
    if (st.ctl.signal.aborted || statusOf(runId) !== 'running') {
      finishMessage(st, 'stopped');
      return;
    }
    if (USAGE_LIMIT_CODES.has(failure.code)) {
      finishMessage(st, 'stopped');
      transitions.apply(runId, 'usage_limit', 'system', { holdUntil: null });
      return;
    }
    finishMessage(st, 'failed');
    transitions.apply(runId, 'error', 'system', { errorCode: failure.code });
  }

  async function drive(runId: string, st: Driving) {
    const row = readRun.get(runId) as RunRow | undefined;
    if (!row || row.status !== 'running') return;
    const run = facts(row);
    const agent = ports.agents.forRun({ agentId: row.agent_id, modelId: row.model_id });
    ports.limits.begin(runId, {
      maxSteps: agent.maxSteps,
      maxRunMinutes: agent.maxRunMinutes,
      unattended: run.unattended,
      steps: row.steps_count,
    });
    ports.limits.enterRunning(runId);
    const offSteer = watch.steers(runId, () => onSteer(runId));
    try {
      await loop(st, run);
    } catch (error) {
      // A Core that closed under the run (quit, test teardown) has no database to record it in:
      // boot recovery finds the run `running` of another boot (L06 §6.1 step 2).
      if (ctx.db.conn.open) fail(st, runId, error);
    } finally {
      offSteer();
      ports.limits.leaveRunning(runId);
      if (ctx.db.conn.open) {
        const status = statusOf(runId);
        if (['completed', 'failed', 'cancelled'].includes(status)) ports.limits.end(runId);
      }
    }
  }

  const driver = {
    toolLog,
    messageOf: (runId: string) => runs.get(runId)?.messageId ?? null,
    start(runId: string): Promise<void> {
      const current = runs.get(runId);
      if (current) return current.done;
      const st: Driving = {
        ctl: new AbortController(),
        stepCtl: null,
        messageId: null,
        steered: false,
        done: Promise.resolve(),
      };
      runs.set(runId, st);
      st.done = drive(runId, st).finally(() => {
        if (runs.get(runId) === st) runs.delete(runId);
      });
      return st.done;
    },
    abort(runId: string, reason: 'stop' | 'kill' | 'quit') {
      const st = runs.get(runId);
      if (!st) return;
      st.ctl.abort(reason);
      // A stop completed the message with the transition (S); the kill switch did not.
      finishMessage(st, 'stopped');
    },
    abortAll(reason: 'kill' | 'quit') {
      for (const runId of [...runs.keys()]) driver.abort(runId, reason);
    },
    driving: () => [...runs.keys()],
    async quit() {
      const ids = [...runs.keys()];
      const pending = ids.map((id) => runs.get(id)?.done);
      for (const runId of ids) {
        driver.abort(runId, 'quit');
        if (statusOf(runId) === 'running') transitions.apply(runId, 'quit', 'system');
      }
      await Promise.allSettled(pending);
    },
    close() {
      driver.abortAll('quit');
      watch.close();
    },
  };
  return driver;
}
