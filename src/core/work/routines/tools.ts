import type { Routine } from '@koda/contracts/entities/automations';
import type { WriteTx } from '../../db';
import { KodaError } from '../../kernel';
import { WORK_TOOL_LIMITS, type WorkTools } from '../../tools';
import type { CallingRun, RoutinesDeps, StoredRoutine } from './ports';

/** The five routine tools (L18 §5.15, L08 §5.10). A refusal is `guardrail.denied`. */

type RoutineToolName =
  'routine_list' | 'routine_create' | 'routine_update' | 'routine_delete' | 'routine_run_now';

const denied = (reason: string): KodaError =>
  new KodaError('guardrail.denied', { params: { reason } });

const listed = (routine: Routine) => ({
  routine_id: routine.id,
  name: routine.name,
  enabled: routine.enabled,
  paused_reason: routine.pausedReason ?? null,
  trigger: routine.trigger,
  next_run_at: routine.nextRunAt ?? null,
  author: routine.author,
});

/** `paused_reason` tells the model that a person has to confirm it first. */
const written = (routine: StoredRoutine) => ({
  output: {
    routine_id: routine.id,
    enabled: routine.enabled === 1,
    paused_reason: routine.paused_reason,
  },
});

export function routineTools(deps: RoutinesDeps): Pick<WorkTools, RoutineToolName> {
  const { db, routines, runs } = deps;

  function runOf(runId: string): CallingRun {
    const run = runs.facts(runId);
    if (!run) throw new KodaError('tool.unavailable');
    return run;
  }

  /** The routine runs one step further down the chain than the run that asks (L09 §5.6.3). */
  function assertDepth(run: CallingRun): void {
    if (run.chainDepth + 1 > deps.maxChainDepth()) throw denied('chain_depth');
  }

  /** Counts and writes in one transaction, so two calls of one step cannot share the last write. */
  function write<T>(
    call: { runId: string; stepId: string },
    apply: (tx: WriteTx, run: CallingRun) => T,
  ): T {
    const run = runOf(call.runId);
    return db.write((tx) => {
      if (runs.writes(run.rootRunId, call.stepId) >= WORK_TOOL_LIMITS.routineWritesPerRun)
        throw denied('routine_limit');
      return apply(tx, run);
    });
  }

  const author = (run: CallingRun) => ({
    runId: run.runId,
    agentId: run.agentId,
    provenance: (current: Parameters<RoutinesDeps['provenance']>[0]) => {
      assertDepth(run);
      return deps.provenance(current, run);
    },
  });

  return {
    routine_list: {
      execute: (_input, call) => {
        const rows = routines.list(runOf(call.runId).agentId).map(listed);
        return Promise.resolve({ output: { routines: rows } });
      },
    },
    routine_create: {
      execute: async ({ name, instruction, trigger }, call) =>
        written(
          write(call, (tx, run) =>
            routines.create(tx, { name, prompt: instruction, trigger }, author(run)),
          ),
        ),
    },
    routine_update: {
      execute: async ({ routine_id: id, name, instruction, trigger }, call) =>
        written(
          write(call, (tx, run) =>
            routines.update(tx, id, { name, prompt: instruction, trigger }, author(run)),
          ),
        ),
    },
    routine_delete: {
      execute: async ({ routine_id: id }, call) => {
        write(call, (tx, run) => routines.remove(tx, id, run.agentId));
        return { output: { ok: true } };
      },
    },
    routine_run_now: {
      execute: async ({ routine_id: id }, call) => {
        const run = runOf(call.runId);
        assertDepth(run);
        const automationRunId = db.write((tx) => routines.runNow(tx, id, run));
        return { output: { routine_id: id, automation_run_id: automationRunId } };
      },
    },
  };
}
