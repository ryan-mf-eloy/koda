import * as z from 'zod';
import type { EngineRuns } from '../../engine';
import type { ApprovalsService, BudgetsService, CapsOf } from '../../guardrails';
import { createGivenCaps, createHostRunServices, type HostRunServices } from '../../host-side/runs';
import { KodaError } from '../../kernel';
import type { ModelPolicyModule } from '../../model-policy';
import type { ProviderNet } from '../../providers';
import type { Secrets } from '../../secrets';
import type { SkillsModule } from '../../skills';
import type { Storage } from '../../storage';
import type { AgentInputsService, AvailabilityCtx } from '../../tools';
import { createOutgoingUsage } from '../../usage';
import { hostModelPolicy } from './m10-host-models';
import { hostSnapshot, type HostCheckouts } from './m10-host-snapshot';
import { late } from './late';
import type { Kernel } from './types';

/**
 * What the Core of a host does otherwise than the one of a desktop (L24b §2.7, §5.15). It works
 * only for its desktop, with what the desktop sends. A desktop has none of this.
 */
export interface ServedByHost {
  policy(module: ModelPolicyModule): ModelPolicyModule;
  /** Only the tools that the bundle of the run names (L24b §5.15). */
  offered(name: string, ctx: AvailabilityCtx): boolean;
  capsOf: CapsOf;
  approvals: { onChanged(approvalId: string): void; runScoped: true };
  onQueued: HostRunServices['onQueued'];
  onLogged: HostRunServices['onLogged'];
  onFinished(runId: string): void;
  serve(deps: {
    engine: EngineRuns;
    net: Pick<ProviderNet, 'probe' | 'checkBaseUrl'>;
    storage: Storage;
    secrets: Secrets;
    skills: Pick<SkillsModule, 'refresh'>;
    checkouts: HostCheckouts;
    safety: {
      budgets: Pick<BudgetsService, 'raised'>;
      approvals: Pick<ApprovalsService, 'get' | 'answerForwarded' | 'retry' | 'continueWithout'>;
    };
    questions: Pick<AgentInputsService, 'answer' | 'isAnswer'>;
  }): HostRunServices;
}

const Names = z.array(z.string());
/** Runs whose tools are kept in memory. More than that never work at the same time. */
const KEPT = 64;

export function servedByHost(k: Kernel): ServedByHost | undefined {
  if (k.config.hostNamespace === undefined) return undefined;
  const services = late<HostRunServices>('runs of the desktop');
  const names = new Map<string, ReadonlySet<string>>();
  const namesOf = k.db.conn.prepare(
    `select l.run_id as id, l.bundle_json is not null as given from runs r
         join link_runs l on l.run_id = r.root_run_id where r.id = ?`,
  );
  const bundled = k.db.conn
    .prepare("select json_extract(bundle_json, '$.tools.names') from link_runs where run_id = ?")
    .pluck();

  function toolsOf(runId: string): ReadonlySet<string> {
    const root = namesOf.get(runId) as { id: string; given: number } | undefined;
    if (!root?.given) return new Set();
    const known = names.get(root.id);
    if (known) return known;
    const found = new Set(Names.parse(JSON.parse(String(bundled.get(root.id)))));
    if (names.size >= KEPT) names.delete(names.keys().next().value ?? '');
    names.set(root.id, found);
    return found;
  }

  return {
    policy: (module) => hostModelPolicy(k.db, module),
    offered: (name, { runId }) => runId === undefined || toolsOf(runId).has(name),
    capsOf: createGivenCaps(k.db).of,
    approvals: { onChanged: (id) => services.get().onApproval(id), runScoped: true },
    onQueued: (tx, runId) => services.get().onQueued(tx, runId),
    onLogged: (sessionId) => services.get().onLogged(sessionId),
    onFinished: (runId) => services.get().onFinished(runId),
    serve({ engine, net, storage, secrets, skills, checkouts, safety, questions }) {
      const { held } = secrets;
      if (!held) throw new KodaError('core.internal', { detail: 'a host without lent keys' });
      const { blobs } = storage;
      held.onLent(() => engine.scheduler.poke());
      const served = createHostRunServices({
        ...{ db: k.db, clock: k.clock, logger: k.logger.child({ module: 'host-runs' }) },
        ...{ engine, blobs, credentials: held, questions },
        snapshot: hostSnapshot(k, {
          ...{ net, blobs, written: () => skills.refresh() },
          checkouts,
        }),
        changeSeq: () => k.feed.head(),
        usage: createOutgoingUsage(k.db),
        budgetRaised: (runId) => safety.budgets.raised(runId),
        approvals: { ...safety.approvals, answer: safety.approvals.answerForwarded },
      });
      services.set(served);
      k.domainBus.on('usage.recorded', () => served.onSpent());
      return served;
    },
  };
}
