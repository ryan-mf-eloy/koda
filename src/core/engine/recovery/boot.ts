import * as z from 'zod';
import type { Logger } from '../../kernel';
import type { EngineCtx } from '../runs/context';
import type { RunTransitions } from '../runs/ports';
import { hasUnknownStep } from '../runs/rows';
import { closeModelWork } from './model-steps';
import { autoResumes } from './policy';
import type {
  BootArgs,
  KillSwitchState,
  OpenCalls,
  OrphanReaper,
  RecoveryReport,
  RecoveryRequests,
  RecoverySettings,
} from './ports';
import type { Rehydration } from './rehydrate';

/**
 * L06 §6.1, the eight boot steps, run once before the RPC server accepts commands (L01 §5.2 step
 * 8; breakdown §2.5 step 11):
 *
 * 1. reap the orphans of earlier boots (P checks pid and start time; async, never blocks boot);
 * 2. `running` runs of another boot → `interrupted`, `recovery_count + 1` (row 33);
 * 3. external-runtime `waiting_*` runs → `interrupted`, their requests cancelled `core_restart`
 *    (row 34; the `run.interrupted` event is the inbox item);
 * 4. open calls (L08 §4.1): `running` in an unknown set → `unknown` with an `outcome_unknown`
 *    approval, otherwise `failed` (`run.interrupted`, synthetic result); `pending` → `cancelled`;
 *    a native `waiting_*` run with a classified call → `interrupted` (row 35);
 * 5. model steps → `failed`, their streaming messages → `stopped` with the partial text;
 * 6. native waits are rehydrated (`rehydrate.ts`);
 * 7. the resume policy (`policy.ts`) re-queues eligible runs at the head (row 37);
 * 8. a scheduler pass re-evaluates `held` runs and dispatches what was re-queued.
 *
 * Every write is a run transition, a tool-call change or a log append: nothing of the dead Core's
 * session log is rewritten except the snapshots §5.1 deletes when a message completes.
 */

export interface BootRecoveryDeps {
  ctx: EngineCtx;
  transitions: RunTransitions;
  reaper: OrphanReaper;
  calls: OpenCalls;
  requests: RecoveryRequests;
  rehydration: Rehydration;
  settings: RecoverySettings;
  killSwitch: KillSwitchState;
  /** Step 8: a scheduler pass (the real Core pokes it: it runs once composition is done). */
  pass(): void;
  safeMode: boolean;
  logger?: Logger | undefined;
}

const RunRowSchema = z.object({ id: z.string(), runtime: z.string(), status: z.string() });
const CandidateSchema = z.object({
  id: z.string(),
  interrupted_at: z.number().nullable(),
  recovery_count: z.number(),
});

const WAITING = "('waiting_approval', 'waiting_input')";

export function createBootRecovery(deps: BootRecoveryDeps) {
  const { ctx, transitions } = deps;

  const rows = (sql: string, ...args: unknown[]) =>
    z.array(RunRowSchema).parse(ctx.db.conn.prepare(sql).all(...args));

  /** Steps 2 and 3: the runs of row 33, and those of row 34 (they wait for the user). */
  function interruptRuns(bootId: string): { crashed: string[]; external: string[] } {
    const out: string[] = [];
    const external: string[] = [];
    const running = rows(
      "select id, runtime, status from runs where status = 'running' and coalesce(boot_id, '') <> ?",
      bootId,
    );
    for (const run of running) {
      if (transitions.apply(run.id, 'boot_found', 'system').to === 'interrupted') out.push(run.id);
    }
    const waiting = rows(
      `select id, runtime, status from runs where status in ${WAITING} and runtime <> 'native'`,
    );
    for (const run of waiting) {
      ctx.db.write((tx) => {
        deps.requests.cancelForRun(run.id, tx);
        if (transitions.apply(run.id, 'boot_found', 'system', {}, tx).to === 'interrupted') {
          external.push(run.id);
        }
      });
    }
    return { crashed: out, external };
  }

  /** Step 4, then row 35 for the native waits whose calls it classified. */
  function classifyCalls() {
    const classified = deps.calls.classifyRunning();
    const cancelled = deps.calls.cancelPending();
    const runOf = ctx.db.conn.prepare('select run_id from tool_calls where step_id = ?').pluck();
    const touched = new Set(
      [...classified.map((c) => c.stepId), ...cancelled].map((id) => runOf.get(id) as string),
    );
    const interrupted: string[] = [];
    for (const run of rows(
      `select id, runtime, status from runs where status in ${WAITING} and runtime = 'native'`,
    )) {
      if (!touched.has(run.id)) continue;
      const moved = transitions.apply(run.id, 'boot_found', 'system', { requestOpen: false });
      if (moved.to === 'interrupted') interrupted.push(run.id);
    }
    return {
      unknown: classified.filter((c) => c.status === 'unknown').map((c) => c.stepId),
      failed: classified.filter((c) => c.status === 'failed').map((c) => c.stepId),
      cancelled,
      interrupted,
    };
  }

  /**
   * Step 7. The runs the previous Core left interrupted: those this boot moved (rows 33, 35), and
   * those its graceful quit moved (row 32: they ran under the previous boot id and were never
   * recovered). A CLI run stopped at a question (row 34; its request is gone) and runs left
   * interrupted for the user at an earlier boot keep waiting for the user.
   */
  function resume(args: BootArgs, found: readonly string[], external: readonly string[]): string[] {
    // Row 32 runs exist only when the previous Core shut down cleanly.
    const previous = args.previousShutdown === 'clean' ? String(Number(args.bootId) - 1) : '';
    const candidates = z.array(CandidateSchema).parse(
      ctx.db.conn
        .prepare(
          `select id, interrupted_at, recovery_count from runs where status = 'interrupted'
             and (id in (select value from json_each(?))
                  or (boot_id = ? and recovery_count = 0))
             and id not in (select value from json_each(?))
           order by queue_ord`,
        )
        .all(JSON.stringify(found), previous, JSON.stringify(external)),
    );
    const at = {
      autoResume: deps.settings.autoResume(),
      killEngaged: deps.killSwitch.isEngaged(),
      safeMode: deps.safeMode,
      previousBootStable: args.previousBootStable,
      now: ctx.clock.now(),
    };
    const resumed: string[] = [];
    for (const run of candidates) {
      const eligible = autoResumes(
        {
          hasUnknownStep: hasUnknownStep(ctx.db, run.id),
          interruptedAt: run.interrupted_at,
          recoveryCount: run.recovery_count,
        },
        at,
      );
      if (!eligible) continue;
      if (transitions.apply(run.id, 'resume', 'system').to === 'queued') resumed.push(run.id);
    }
    return resumed;
  }

  return {
    recover(args: BootArgs): RecoveryReport {
      const reaped = deps.reaper.reapOrphans(args.bootId).catch((error: unknown) => {
        deps.logger?.warn('orphan processes not reaped', { error });
        return { reaped: [], skipped: [] };
      });
      const interrupted = interruptRuns(args.bootId);
      const calls = classifyCalls();
      const model = ctx.db.write((tx) => closeModelWork(ctx, tx));
      const rehydrated = deps.rehydration.park();
      const found = [...interrupted.crashed, ...calls.interrupted];
      const resumed = resume(args, found, interrupted.external);
      if (!deps.safeMode) deps.pass();
      const report: RecoveryReport = {
        interrupted: [...found, ...interrupted.external],
        unknown: calls.unknown,
        failed: calls.failed,
        cancelled: calls.cancelled,
        modelSteps: model.modelSteps,
        stoppedMessages: model.stoppedMessages,
        rehydrated,
        resumed,
        reaped,
      };
      if (report.interrupted.length + calls.cancelled.length + model.modelSteps.length > 0) {
        deps.logger?.info('runs recovered', {
          interrupted: report.interrupted.length,
          unknown: calls.unknown.length,
          failed: calls.failed.length,
          resumed: resumed.length,
        });
      }
      return report;
    },
  };
}
