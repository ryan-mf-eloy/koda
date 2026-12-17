import { firstTool } from './directive';
import { KodaError } from '../../kernel';
import type { RunTransitions } from '../runs/ports';
import { countSlots, limitFull } from '../scheduler/slots';
import {
  modelStep,
  type RunFacts,
  type StepControl,
  type StepDeps,
  type StepOutcome,
} from './model-step';
import { USAGE_LIMIT_CODES } from './failure';
import { crossingBlocked, modelNotice } from './model-notice';
import type { RoutedModel, RunnerRouting } from './ports';

/** L04 §5.9. The retry policy has already handled backoff before we see these failures. */
const TRIGGERS: ReadonlySet<string> = new Set([
  'provider.usage_limit',
  'provider.rate_limited',
  'provider.billing',
  'provider.auth_failed',
  'provider.timeout',
  'provider.overloaded',
  'provider.model_unavailable',
  'model.unavailable',
]);
const MAX_MODEL_HOPS = 2;

type Failed = Extract<StepOutcome, { kind: 'failed' }>;
type Next = StepOutcome | { kind: 'switch'; modelId: string };
interface Deps extends StepDeps {
  transitions: RunTransitions;
}

function move(
  d: Deps,
  run: RunFacts,
  to: RoutedModel,
  reason: string,
  discard?: Failed['discardPartial'],
): Next {
  const { ctx } = d;
  return ctx.db.write((tx) => {
    discard?.(tx);
    const payload = { from: run.modelId, to: to.modelId, reason };
    tx.conn
      .prepare('update runs set model_id = ?, provider_connection_id = ? where id = ?')
      .run(to.modelId, to.connectionId, run.runId);
    ctx.log.append(tx, run.sessionId, {
      type: 'model.fallback',
      principal: 'system',
      runId: run.runId,
      payload,
    });
    modelNotice(ctx, tx, run, 'run.notice.model_fallback', { from: run.modelId, to: to.modelId });
    // Moving a running chat must not oversubscribe the destination connection (L06 §5.4).
    const full = limitFull(ctx, countSlots(tx, run.runId), {
      id: run.runId,
      agent_id: run.agentId,
      provider_connection_id: to.connectionId,
    });
    if (full) {
      d.transitions.apply(run.runId, 'condition', 'system', { holdReason: full }, tx);
      return { kind: 'gated' };
    }
    return { kind: 'switch', modelId: to.modelId };
  });
}

/** Count persisted hops as well as those made since dispatch. A resume grants no extra hops. */
function fallback(
  d: Deps,
  routing: RunnerRouting,
  run: RunFacts,
  source: RoutedModel,
  code: string,
  discard?: Failed['discardPartial'],
): Next | null {
  const history = d.ctx.db.conn
    .prepare(
      `
    select json_extract(payload, '$.from') as source, json_extract(payload, '$.to') as target
    from session_events where run_id=? and type='model.fallback' order by seq limit ?
  `,
    )
    .all(run.runId, MAX_MODEL_HOPS) as { source: string; target: string }[];
  if (history.length >= MAX_MODEL_HOPS) return null;
  const tried = new Set(history.flatMap((h) => [h.source, h.target]));
  tried.add(run.modelId);
  for (const proposal of routing.fallbacks(run.agentId)) {
    const { modelId } = proposal;
    if (tried.has(modelId)) continue;
    const target = routing.select({ ...run, modelId });
    if (!target || target.cooldownUntil !== null) continue;
    if (!proposal.allowCrossing && routing.crosses(source, target)) {
      crossingBlocked(d.ctx, run, modelId);
      continue;
    }
    return move(d, run, target, code.replace(/^(provider|model)\./, ''), discard);
  }
  return null;
}

/** A released usage hold is an explicit Retry or a successful credential test (L06 row 30a). */
function retryingHold(d: Deps, runId: string) {
  return (
    d.ctx.db.conn
      .prepare(
        `select json_extract(payload,'$.holdReason')
    from session_events where type='run.state_changed' and run_id=? and json_extract(payload,'$.to')='held'
    order by seq desc limit 1`,
      )
      .pluck()
      .get(runId) === 'usage-limit'
  );
}

function cooling(d: Deps, routing: RunnerRouting, run: RunFacts, model: RoutedModel): Next | null {
  if (model.cooldownUntil === null || retryingHold(d, run.runId)) return null;
  return (
    fallback(d, routing, run, model, 'cooldown') ?? {
      kind: 'failed',
      error: new KodaError('provider.rate_limited'),
      resetAt: model.cooldownUntil,
    }
  );
}

function afterFailure(
  d: Deps,
  routing: RunnerRouting,
  run: RunFacts,
  model: RoutedModel,
  outcome: Failed,
  unavailable: Set<string>,
): Next {
  const code = outcome.error.code;
  if (code === 'provider.auth_failed') routing.rejectCredential(model.credentialId);
  if (USAGE_LIMIT_CODES.has(code) || (outcome.error.retryable && outcome.resetAt !== null)) {
    outcome.resetAt = routing.limit(model, code, outcome.resetAt);
  }
  if (!routing.permitted(run.runId, run.agentId, model)) {
    crossingBlocked(d.ctx, run, run.modelId);
    return outcome;
  }
  if (code !== 'provider.model_unavailable' && code !== 'model.unavailable') {
    unavailable.add(model.credentialId);
    const next = routing.select(run, unavailable);
    if (next?.cooldownUntil === null) {
      if (outcome.discardPartial) d.ctx.db.write(outcome.discardPartial);
      return { kind: 'switch', modelId: run.modelId };
    }
  }
  unavailable.clear();
  return fallback(d, routing, run, model, code, outcome.discardPartial) ?? outcome;
}

/** Failed credentials are local to this dispatch and model. Another model may share a key. */
export function createRoutedStep(d: Deps) {
  let initial = true;
  async function next(
    run: RunFacts,
    messageId: string,
    control: StepControl,
  ): Promise<StepOutcome> {
    if (initial) {
      initial = false;
      const command = firstTool(d.ctx, run);
      if (command) return { kind: 'calls', initial: true, calls: [command] };
    }
    return modelStep(d, run, messageId, control);
  }
  const routing = d.ports.routing;
  const unavailable = new Set<string>();
  return async (run: RunFacts, messageId: string, control: StepControl): Promise<Next> => {
    if (!routing) return next(run, messageId, control);
    const model = routing.select(run, unavailable);
    if (!model) return { kind: 'failed', error: new KodaError('model.unavailable'), resetAt: null };
    if (!routing.permitted(run.runId, run.agentId, model)) {
      crossingBlocked(d.ctx, run, run.modelId);
      return { kind: 'failed', error: new KodaError('model.unavailable'), resetAt: null };
    }
    const skip = cooling(d, routing, run, model);
    if (skip) return skip;
    const outcome = await next(run, messageId, { ...control, model });
    if (outcome.kind !== 'failed' || !TRIGGERS.has(outcome.error.code) || control.signal.aborted)
      return outcome;
    return afterFailure(d, routing, run, model, outcome, unavailable);
  };
}
