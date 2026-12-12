import type { ApprovalDetails } from '@koda/contracts/entities/approval';
import { EffortLevelSchema } from '@koda/contracts/entities/common';
import { KodaError, isKodaError, type Logger } from '../../kernel';
import type { EngineCtx } from '../runs/context';
import type { MessageWriter, RunTransitions } from '../runs/ports';
import { modelStep, type RunFacts } from './model-step';
import type { LimitVerdict, RunDriver, RunnerPorts } from './ports';
import { toolSessionLog } from './step-rows';
import { createFailures } from './failure';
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
  catchUp(runId: string): void;
  close(): void;
} {
  const { ctx, transitions, writer, ports } = deps;
  const runs = new Map<string, Driving>();
  const watch = createRunWatch(ctx, ports.commits);
  const failures = createFailures({
    transitions,
    commits: ports.commits,
    resetAt: (runId) => ports.usageReset?.resetAt(runId) ?? null,
    logger: deps.logger,
  });
  const readRun = ctx.db.conn.prepare(
    `select id, status, session_id, conversation_id, agent_id, model_id, effort, unattended,
       root_run_id, parent_run_id, steps_count from runs where id = ?`,
  );
  const statusOf = (runId: string) =>
    (ctx.db.conn.prepare('select status from runs where id = ?').pluck().get(runId) as
      string | undefined) ?? 'cancelled';
  const toolLog = toolSessionLog(ctx, (runId) => runs.get(runId)?.messageId ?? null);
  const approvalAnswer = ctx.db.conn.prepare('select state, answer from approvals where id = ?');
  /** The run's own approval was answered with its grant (`continue`, `extend`). */
  const grantedBy = (approvalId: string) => {
    const row = approvalAnswer.get(approvalId) as
      { state: string; answer: string | null } | undefined;
    return row?.state === 'answered' && (row.answer === 'continue' || row.answer === 'extend');
  };
  /** The run's last `limit` approval, if answered `continue` and not yet used by a model step. */
  const lastLimit = ctx.db.conn.prepare(
    `select a.state, a.answer, e.seq from approvals a
       join session_events e on e.run_id = a.run_id and e.type = 'approval.requested'
                            and json_extract(e.payload, '$.approvalId') = a.id
      where a.run_id = ? and a.kind = 'limit' order by e.seq desc limit 1`,
  );
  const stepAfter = ctx.db.conn
    .prepare(
      "select 1 from session_events where run_id = ? and type = 'step.started' and seq > ? limit 1",
    )
    .pluck();
  const unusedContinue = (runId: string) => {
    const last = lastLimit.get(runId) as
      { state: string; answer: string | null; seq: number } | undefined;
    if (last?.state !== 'answered' || last.answer !== 'continue') return false;
    return stepAfter.get(runId, last.seq) === undefined;
  };
  /** A request of the run opened before its last steer and still open (rows 16, 16a). */
  const openBeforeSteer = ctx.db.conn
    .prepare(
      `select 1 from session_events e
        where e.run_id = ? and e.seq < ?
          and ((e.type = 'approval.requested' and exists (select 1 from approvals a
                  where a.id = json_extract(e.payload, '$.approvalId') and a.state = 'pending'
                    and a.blocking = 1))
            or (e.type = 'input.requested' and exists (select 1 from agent_inputs i
                  where i.id = json_extract(e.payload, '$.requestId') and i.state = 'pending')))
        limit 1`,
    )
    .pluck();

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

  /**
   * Rows 16, 16a: the steer closes the run's open requests, unless an `outcome_unknown` approval
   * is pending (16a): then nothing is superseded and the run's agent inputs stay open too.
   */
  const supersedeRequests = (runId: string) => {
    const status = statusOf(runId);
    if (status !== 'running' && status !== 'waiting_approval' && status !== 'waiting_input') return;
    ctx.db.write((tx) => {
      if (ports.approvals.supersede(runId, tx).steerWaits) return;
      ports.approvals.cancelInputs(runId, tx);
    });
  };

  /** Steer (L06 §5.5): cut the stream, or close the run's open requests (rows 16, 16a). */
  const onSteer = (runId: string) => {
    const st = runs.get(runId);
    if (!st) return;
    st.steered = true;
    st.stepCtl?.abort('steer');
    supersedeRequests(runId);
  };

  /**
   * Raises the run's own approval and waits for its answer. `granted`: answered `continue` or
   * `extend`; `denied`: back in `running` without that answer (a steer superseded it, row 16:
   * "superseded = deny"); `left`: the run left `running` (stop, pause, hold, quit).
   */
  async function park(
    st: Driving,
    run: RunFacts,
    kind: 'limit' | 'budget',
    event: 'limit_reached' | 'budget_run',
  ): Promise<'granted' | 'denied' | 'left'> {
    const approvalId = ctx.db.write((tx) => {
      const raised = ports.approvals.raise(
        { kind, runId: run.runId, details: NO_DETAILS, messageId: st.messageId },
        tx,
      );
      transitions.apply(run.runId, event, 'system', {}, tx);
      return raised.approvalId;
    });
    ports.limits.leaveRunning(run.runId);
    const state = await watch.settled(run.runId, st.ctl.signal);
    if (state !== 'running') return 'left';
    ports.limits.enterRunning(run.runId);
    return grantedBy(approvalId) ? 'granted' : 'denied';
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

  /**
   * A's limits before a step (the run may wait on a `limit` approval): `go`, `again` (a steer
   * superseded the approval: no grant, the limit is evaluated again at the next step, row 16) or
   * `stop` (the run left `running`).
   */
  async function limitsAllow(
    st: Driving,
    run: RunFacts,
    verdict: LimitVerdict,
  ): Promise<'go' | 'again' | 'stop'> {
    if (verdict.kind === 'ok' || verdict.kind === 'repeated_call') return 'go';
    if (verdict.kind === 'loop_detected') {
      throw new KodaError('limit.reached', { params: { limit: 'loop_detected' } });
    }
    const parked = await park(st, run, 'limit', 'limit_reached');
    if (parked === 'granted') ports.limits.continued(run.runId, verdict.limit);
    return parked === 'granted' ? 'go' : parked === 'denied' ? 'again' : 'stop';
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
      const allowed = await limitsAllow(st, run, ports.limits.step(run.runId));
      if (allowed === 'again') continue;
      if (allowed === 'stop') {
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
          // Superseded by a steer = deny (row 16): no call now; the next step asks again.
          return (await park(st, run, 'budget', 'budget_run')) === 'granted';
        },
      });
      st.stepCtl = null;
      if (outcome.kind === 'failed') {
        fail(st, run.runId, outcome.error, outcome.resetAt);
        return;
      }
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

  /** Rows 26, 27, 31 after a failure (`failure.ts`); a stopped or aborted run only ends its message. */
  function fail(st: Driving, runId: string, error: unknown, holdUntil: number | null = null) {
    if (!isKodaError(error)) deps.logger?.error('run driver failed', { runId, error });
    if (st.ctl.signal.aborted || statusOf(runId) !== 'running') {
      finishMessage(st, 'stopped');
      return;
    }
    failures.record(runId, error, holdUntil, (status) => finishMessage(st, status));
  }

  /**
   * A run driven afresh (a dispatch, or an answer or steer that returned it to `running` while no
   * driver waited on it: a pause, a restart): a `continue` the user gave its `limit` approval
   * meanwhile is granted (row 9), and a steer that arrived meanwhile closes the requests it
   * supersedes (rows 16, 16a).
   */
  function catchUp(runId: string, limits: boolean) {
    if (limits && unusedContinue(runId)) {
      ports.limits.continued(runId, 'steps');
    }
    const steer = watch.lastSteer(runId);
    if (steer > 0 && openBeforeSteer.get(runId, steer) !== undefined) supersedeRequests(runId);
  }

  async function drive(runId: string, st: Driving) {
    const row = readRun.get(runId) as RunRow | undefined;
    if (!row || row.status !== 'running') return;
    let offSteer = () => undefined as void;
    try {
      // Inside the try (adv-m3 engine #12): a failure here fails the run instead of leaving it
      // `running` with no driver.
      const run = facts(row);
      const agent = ports.agents.forRun({ agentId: row.agent_id, modelId: row.model_id });
      ports.limits.begin(runId, {
        maxSteps: agent.maxSteps,
        maxRunMinutes: agent.maxRunMinutes,
        unattended: run.unattended,
        steps: row.steps_count,
      });
      ports.limits.enterRunning(runId);
      offSteer = watch.steers(runId, () => onSteer(runId));
      catchUp(runId, true);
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
      ports.retries?.abort?.(runId, reason);
      const st = runs.get(runId);
      if (!st) return;
      st.ctl.abort(reason);
      // A stop completed the message with the transition (S); the kill switch did not.
      finishMessage(st, 'stopped');
    },
    abortAll(reason: 'kill' | 'quit') {
      ports.retries?.abortAll?.(reason);
      for (const runId of [...runs.keys()]) driver.abort(runId, reason);
    },
    driving: () => [...runs.keys()],
    /** Rows 16, 16a for a run no driver watched when it was steered (the wrapper calls it). */
    catchUp: (runId: string) => {
      if (!runs.has(runId)) catchUp(runId, false);
    },
    async quit() {
      const ids = [...runs.keys()];
      const pending = ids.map((id) => runs.get(id)?.done);
      ports.retries?.abortAll?.('quit');
      for (const runId of ids) {
        driver.abort(runId, 'quit');
        if (statusOf(runId) === 'running') transitions.apply(runId, 'quit', 'system');
      }
      await Promise.allSettled([...pending, ports.retries?.drained?.()]);
    },
    close() {
      driver.abortAll('quit');
      watch.close();
      failures.close();
    },
  };
  return driver;
}
