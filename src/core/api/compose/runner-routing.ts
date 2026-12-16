import type { EngineRuns } from '../../engine';
import { KodaError } from '../../kernel';
import type { ModelPolicyModule } from '../../model-policy';
import type { Providers } from '../../providers';
import type { Kernel } from './types';

/** The scheduler and the native chat must consult the same pin and live credential status. */
export function nativeRoutingOf(k: Kernel, providers: Providers, policy: ModelPolicyModule) {
  const find = k.db.conn.prepare('select agent_id, model_id from runs where id = ?');
  const read = (runId: string) =>
    find.get(runId) as { agent_id: string; model_id: string } | undefined;
  function select(agentId: string, modelId: string, unavailable?: ReadonlySet<string>) {
    const model = providers.directory.model(modelId);
    if (!model) return null;
    const credentialId = policy.pin(agentId, modelId);
    return providers.selection.selectCredential(model.connectionId, { credentialId }, unavailable);
  }

  return {
    credentialReady(runId: string) {
      const run = read(runId);
      return !run || !!select(run.agent_id, run.model_id);
    },
    target(modelId: string, credentialId?: string, runId?: string) {
      if (!runId) return providers.targets.target(modelId, credentialId);
      const run = read(runId);
      if (!run || run.model_id !== modelId) throw new KodaError('model.unavailable');
      const current = select(run.agent_id, modelId);
      if (!current || (credentialId !== undefined && credentialId !== current.id)) {
        throw new KodaError('provider.auth_failed');
      }
      if (current.kind === 'cli') throw new KodaError('provider.subscription_unsupported');
      return providers.targets.target(modelId, current.id);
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
