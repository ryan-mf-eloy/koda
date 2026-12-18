import type { WriteTx } from '../../db';
import { requireRun } from '../runs/rows';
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
import { noteCredentialLimit, preventCliReplay } from './failure';
import { crossingBlocked, modelNotice } from './model-notice';
import type { RoutedModel, RunnerRouting } from './ports';

/** L04 §5.9. The retry policy has already handled backoff before we see these failures. */
const TRIGGERS: ReadonlySet<string> = new Set([
  'provider.usage_limit',
  'provider.rate_limited',
  'provider.billing',
  'provider.auth_failed',
  'provider.cli_signed_out',
  'provider.timeout',
  'provider.overloaded',
  'provider.model_unavailable',
  'model.unavailable',
]);
const MAX_MODEL_HOPS = 2;

type Failed = Extract<StepOutcome, { kind: 'failed' }>;
type Next = StepOutcome | { kind: 'switch'; modelId: string; sessionId?: string };
type Moving = Next | Promise<Next>;
interface Deps extends StepDeps {
  transitions: RunTransitions;
}

function confirmFallback(
  d: Deps,
  tx: WriteTx,
  run: RunFacts,
  source: RoutedModel,
  to: RoutedModel,
) {
  const routing = d.ports.routing;
  const fresh = routing?.select({ ...run, modelId: to.modelId });
  const grant = routing?.fallbacks(run.agentId).find((f) => f.modelId === to.modelId);
  if (
    !routing ||
    !grant ||
    fresh?.credentialId !== to.credentialId ||
    fresh.connectionId !== to.connectionId ||
    fresh.runtime !== to.runtime ||
    fresh.cooldownUntil !== null ||
    (!grant.allowCrossing && routing.crosses(source, to)) ||
    requireRun(tx, run.runId).status !== 'running'
  )
    throw new KodaError('handoff.failed');
}

function move(
  d: Deps,
  run: RunFacts,
  source: RoutedModel,
  to: RoutedModel,
  reason: string,
  discard?: Failed['discardPartial'],
): Moving {
  const { ctx } = d;
  const current = requireRun(ctx.db, run.runId);
  const runtime = to.runtime ?? 'native';
  const change = (tx: WriteTx, sessionId: string): Next => {
    if (sessionId !== run.sessionId) {
      confirmFallback(d, tx, run, source, to);
      tx.conn
        .prepare('update runs set session_id=? where session_id=? and queue_ord>=?')
        .run(sessionId, run.sessionId, current.queue_ord);
    }
    discard?.(tx);
    const payload = { from: run.modelId, to: to.modelId, reason };
    tx.conn
      .prepare('update runs set model_id = ?, provider_connection_id = ?,runtime=? where id = ?')
      .run(to.modelId, to.connectionId, runtime, run.runId);
    if (sessionId !== run.sessionId) ctx.cli?.verifyRun(run.runId, to.credentialId);
    ctx.log.append(tx, sessionId, {
      type: 'model.fallback',
      principal: 'system',
      runId: run.runId,
      payload,
    });
    modelNotice(ctx, tx, { ...run, sessionId }, 'run.notice.model_fallback', {
      from: run.modelId,
      to: to.modelId,
    });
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
    return { kind: 'switch', modelId: to.modelId, sessionId };
  };
  if (runtime === current.runtime) return ctx.db.write((tx) => change(tx, run.sessionId));
  if (!ctx.cli) return { kind: 'failed', error: new KodaError('handoff.failed'), resetAt: null };
  return ctx.cli.transfer({ ...run, principal: 'system' }, change);
}

/** Count persisted hops as well as those made since dispatch. A resume grants no extra hops. */
function fallback(
  d: Deps,
  routing: RunnerRouting,
  run: RunFacts,
  source: RoutedModel,
  code: string,
  discard?: Failed['discardPartial'],
): Moving | null {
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
    if (
      source.runtime &&
      source.runtime !== 'native' &&
      target.runtime === source.runtime &&
      target.credentialId !== source.credentialId
    )
      continue;
    if (!proposal.allowCrossing && routing.crosses(source, target)) {
      crossingBlocked(d.ctx, run, modelId);
      continue;
    }
    return move(d, run, source, target, code.replace(/^(provider|model)\./, ''), discard);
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

function cooling(
  d: Deps,
  routing: RunnerRouting,
  run: RunFacts,
  model: RoutedModel,
): Moving | null {
  if (model.cooldownUntil === null || retryingHold(d, run.runId)) return null;
  return (
    fallback(d, routing, run, model, 'cooldown') ?? {
      kind: 'failed',
      error: new KodaError('provider.rate_limited'),
      resetAt: model.cooldownUntil,
    }
  );
}

function isCliLoginFailure(model: RoutedModel, code: string) {
  return (
    (model.runtime ?? 'native') !== 'native' &&
    (code === 'provider.auth_failed' || code === 'provider.cli_signed_out')
  );
}

function loginFailed(
  d: Deps,
  routing: RunnerRouting,
  run: RunFacts,
  model: RoutedModel,
  outcome: Failed,
): Moving {
  const code = outcome.error.code;
  // The selected account can be local while the actual login belongs to a remote host.
  const credential = outcome.cliAttempt?.credentialId ?? d.ctx.cli?.credential(run);
  const permitted = routing.permitted(run.runId, run.agentId, model);
  if (credential) routing.rejectCredential(credential);
  const stop = preventCliReplay(d.ctx.db, run.runId, outcome);
  if (stop) return stop;
  if (permitted) {
    const move = fallback(d, routing, run, model, code, outcome.discardPartial);
    if (move) return move;
  }
  d.transitions.apply(run.runId, 'condition', 'system', {
    holdReason: 'runtime-unavailable',
    errorCode: code,
  });
  return { kind: 'gated' };
}

function afterFailure(
  d: Deps,
  routing: RunnerRouting,
  run: RunFacts,
  model: RoutedModel,
  outcome: Failed,
  unavailable: Set<string>,
): Moving {
  const code = outcome.error.code;
  if (isCliLoginFailure(model, code)) {
    return loginFailed(d, routing, run, model, outcome);
  }
  if (code === 'provider.auth_failed') routing.rejectCredential(model.credentialId);
  noteCredentialLimit(routing, model, outcome);
  const stop = preventCliReplay(d.ctx.db, run.runId, outcome);
  if (stop) return stop;
  if (!routing.permitted(run.runId, run.agentId, model)) {
    crossingBlocked(d.ctx, run, run.modelId);
    return outcome;
  }
  if (code !== 'provider.model_unavailable' && code !== 'model.unavailable') {
    unavailable.add(model.credentialId);
    const next = routing.select(run, unavailable);
    if (
      next?.cooldownUntil === null &&
      next.runtime === model.runtime &&
      (model.runtime ?? 'native') === 'native'
    ) {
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
    const runtime = requireRun(d.ctx.db, run.runId).runtime;
    if (initial) {
      initial = false;
      const command = firstTool(d.ctx, run);
      if (command) {
        if (
          runtime !== 'native' &&
          command.toolName === 'load_skill' &&
          !d.ctx.cli?.verifyRun(run.runId, control.model?.credentialId)?.skillsSynced
        )
          throw new KodaError('skill.not_available');
        return { kind: 'calls', initial: true, calls: [command] };
      }
    }
    if (runtime !== 'native') {
      if (!d.ctx.cli || !control.model)
        return { kind: 'failed', error: new KodaError('runtime.not_installed'), resetAt: null };
      return d.ctx.cli.step(run, messageId, control, control.model, d.ports);
    }
    return modelStep(d, run, messageId, control);
  }
  const routing = d.ports.routing;
  const unavailable = new Set<string>();
  return async (run: RunFacts, messageId: string, control: StepControl): Promise<Next> => {
    if (!routing) return next(run, messageId, control);
    const model = routing.select(run, unavailable);
    if (!model) return { kind: 'failed', error: new KodaError('model.unavailable'), resetAt: null };
    if ((model.runtime ?? 'native') !== requireRun(d.ctx.db, run.runId).runtime)
      return { kind: 'failed', error: new KodaError('runtime.ack_stale'), resetAt: null };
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
