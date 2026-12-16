import type { Db } from '../../db';
import type { Clock } from '../../kernel';
import type { SecretRedactor } from '../../secrets';
import type { ToolCallOutcome, ToolCallRequest, ToolSessionLog } from '../ports';
import type { Registry } from '../registry/registry';
import { argsColumns } from './prepare';
import { recordFailed } from './record';

/**
 * Ordering inside a step (L08 §5.3, core6#8; AC 20, AC 46). Calls run in emission order; only a
 * maximal run of adjacent parallel-eligible calls (tool `parallel`, classes only `read`/`network`)
 * runs concurrently, at most 8 at a time, and each is launched only once the call before it has
 * been admitted (started, or ended without running), so a call waiting for approval holds every
 * later call. The 17th and later calls get `tool.too_many_calls` and never run.
 */

export const MAX_CALLS_PER_STEP = 16;
/**
 * Calls past the limit that still get a `failed` row (adv-m3 tools #24): a step emitting more
 * gets the same answer for each, without one database row per call.
 */
export const MAX_RECORDED_OVERFLOW = 48;
export const MAX_PARALLEL = 8;

type RunOne = (
  call: ToolCallRequest,
  signal: AbortSignal,
  admitted?: () => void,
) => Promise<ToolCallOutcome>;

export interface StepDeps {
  db: Db;
  clock: Clock;
  log: ToolSessionLog;
  redactor: SecretRedactor;
  registry: Registry;
  runOne: RunOne;
}

function eligible(registry: Registry, call: ToolCallRequest): boolean {
  const spec = registry.spec(call.toolName);
  if (!spec || spec.concurrency !== 'parallel' || typeof spec.classes === 'function') return false;
  return registry
    .effectiveFor(spec.name, spec.classes)
    .every((c) => c === 'read' || c === 'network');
}

function tooMany(deps: StepDeps, call: ToolCallRequest, record: boolean): ToolCallOutcome {
  const text = `Error tool.too_many_calls: at most ${MAX_CALLS_PER_STEP} calls run per step; this call did not run.`;
  const errorCode = 'tool.too_many_calls';
  if (!record) return { status: 'failed', modelResult: text, errorCode };
  const cols = argsColumns(deps.redactor, call.args);
  const now = deps.clock.now();
  deps.db.write((tx) => recordFailed(deps.log, tx, call, { ...cols, errorCode, text, now }));
  return { status: 'failed', modelResult: text, errorCode };
}

async function runGroup(
  deps: StepDeps,
  group: readonly { call: ToolCallRequest; index: number }[],
  outcomes: ToolCallOutcome[],
  signal: AbortSignal,
) {
  const running = new Set<Promise<void>>();
  // A rejection can arrive before admission or after another reader starts. Observe it once,
  // stop admitting work and drain the already admitted group before failing the step.
  let failure: { error: unknown } | undefined;
  for (const { call, index } of group) {
    while (running.size >= MAX_PARALLEL) await Promise.race(running);
    if (failure) break;
    let admit: () => void = () => undefined;
    const admitted = new Promise<void>((resolve) => {
      admit = resolve;
    });
    const task = deps.runOne(call, signal, admit).then(
      (outcome) => {
        outcomes[index] = outcome;
      },
      (error: unknown) => {
        failure ??= { error };
      },
    );
    const tracked = task.finally(() => running.delete(tracked));
    running.add(tracked);
    await Promise.race([admitted, tracked]);
  }
  await Promise.all(running);
  if (failure) throw failure.error;
}

export async function runStep(
  deps: StepDeps,
  calls: readonly ToolCallRequest[],
  signal: AbortSignal,
): Promise<ToolCallOutcome[]> {
  const outcomes: ToolCallOutcome[] = [];
  const allowed = calls.slice(0, MAX_CALLS_PER_STEP);
  let i = 0;
  while (i < allowed.length) {
    const call = allowed[i];
    if (!call) break;
    if (!eligible(deps.registry, call)) {
      outcomes[i] = await deps.runOne(call, signal);
      i += 1;
      continue;
    }
    const group: { call: ToolCallRequest; index: number }[] = [];
    while (i < allowed.length) {
      const next = allowed[i];
      if (!next || !eligible(deps.registry, next)) break;
      group.push({ call: next, index: i });
      i += 1;
    }
    await runGroup(deps, group, outcomes, signal);
  }
  calls.slice(MAX_CALLS_PER_STEP).forEach((call, k) => {
    outcomes[MAX_CALLS_PER_STEP + k] = tooMany(deps, call, k < MAX_RECORDED_OVERFLOW);
  });
  return outcomes;
}
