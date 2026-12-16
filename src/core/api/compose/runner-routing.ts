import type { CatalogueModule } from '../../catalogue';
import type { EngineRuns, RunnerPorts } from '../../engine';
import { KodaError } from '../../kernel';
import type { ModelPolicyModule } from '../../model-policy';
import type { Providers } from '../../providers';
import type { Kernel } from './types';

/** The scheduler and the native chat must consult the same pin and live credential status. */
type Routing = NonNullable<RunnerPorts['routing']>;
export function nativeRoutingOf(
  k: Kernel,
  providers: Providers,
  policy: ModelPolicyModule,
  catalogue: CatalogueModule,
): Routing & { credentialReady(runId: string): boolean; target: Providers['targets']['target'] } {
  const find = k.db.conn.prepare('select agent_id, model_id from runs where id = ?');
  const read = (runId: string) =>
    find.get(runId) as { agent_id: string; model_id: string } | undefined;
  function credential(agentId: string, modelId: string, unavailable?: ReadonlySet<string>) {
    const model = providers.directory.model(modelId);
    if (!model) return null;
    const credentialId = policy.pin(agentId, modelId);
    return providers.selection.selectCredential(model.connectionId, { credentialId }, unavailable);
  }

  const history = k.db.conn.prepare(`
    select json_extract(payload, '$.from') as source, json_extract(payload, '$.to') as target
      from session_events where run_id=? and type='model.fallback' order by seq desc limit 1
  `);
  // A hold, tool call or backoff may outlive the permission that authorised the last hop.
  function permitted(
    runId: string,
    agentId: string,
    model: { modelId: string; credentialId: string },
  ) {
    const last = history.get(runId) as { source: string; target: string } | undefined;
    if (!last || last.target !== model.modelId) return true;
    const source = { modelId: last.source, credentialId: policy.pin(agentId, last.source) };
    return (
      !policy.policy.isCrossingHop(source, model) ||
      policy.fallbacks(agentId).some((f) => f.modelId === model.modelId && f.allowCrossing)
    );
  }
  return {
    fallbacks: policy.fallbacks,
    crosses: policy.policy.isCrossingHop,
    permitted,
    rejectCredential: providers.recordAuthFailure,
    select({ modelId, agentId, effort }, unavailable) {
      const model = providers.directory.model(modelId);
      if (
        !model?.enabled ||
        !model.available ||
        model.profile.runtime !== 'native' ||
        !providers.directory.connection(model.connectionId)?.enabled
      )
        return null;
      const selected = credential(agentId, modelId, unavailable);
      if (!selected || selected.kind === 'cli') return null;
      return {
        modelId,
        connectionId: model.connectionId,
        credentialId: selected.id,
        effort: catalogue.effort.resolve(effort, model.profile.efforts).effective,
      };
    },
    credentialReady(runId: string) {
      const run = read(runId);
      return !run || !!credential(run.agent_id, run.model_id);
    },
    target(modelId: string, credentialId?: string, runId?: string) {
      if (!runId) return providers.targets.target(modelId, credentialId);
      const run = read(runId);
      if (!run || run.model_id !== modelId) throw new KodaError('model.unavailable');
      const current = credential(run.agent_id, modelId);
      if (!current) throw new KodaError('model.unavailable');
      const chosen = credentialId ?? current.id;
      if (chosen !== current.id && !providers.directory.credential(chosen)?.rotateOnLimit) {
        throw new KodaError('model.unavailable');
      }
      if (!permitted(runId, run.agent_id, { modelId, credentialId: chosen }))
        throw new KodaError('model.unavailable');
      if (providers.directory.credential(chosen)?.kind === 'cli')
        throw new KodaError('provider.subscription_unsupported');
      return providers.targets.target(modelId, chosen);
    },
  };
}

/** L06 row 30a: only a successful explicit test of the billed credential resumes a held run. */
export function resumeOnTest(k: Kernel, providers: Providers, engine: EngineRuns) {
  const matching = k.db.conn.prepare(
    `select r.id from runs r where status = 'held' and hold_reason = 'usage-limit'
       and (select credential_id from usage_events u where u.run_id = r.id and u.purpose = 'chat'
            order by u.rowid desc limit 1) = ?`,
  );
  return providers.onUserTestPassed((id) => {
    if (!k.db.conn.open || engine.ctx.killSwitch.isEngaged()) return;
    const rows = matching.all(id) as { id: string }[];
    if (rows.length === 0) return;
    k.db.write((tx) => {
      for (const row of rows) engine.transitions.apply(row.id, 'resume', 'system', {}, tx);
    });
  });
}
