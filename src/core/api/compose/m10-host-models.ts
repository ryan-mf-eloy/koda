import * as z from 'zod';
import { BRANDS } from '@koda/contracts/providers/brands';
import { ProviderBrandSchema } from '@koda/contracts/entities/provider';
import type { BundleModel, RunBundleV1 } from '@koda/contracts/link/run-bundle';
import type { Db, WriteTx } from '../../db';
import type { ModelPolicyModule } from '../../model-policy';
import { asKodaError } from '../../kernel';
import type { ProviderNet } from '../../providers';
import type { Kernel } from './types';

/**
 * The models of a run on a host (L24b §5.15). The desktop chose them, with their prices and with
 * the accounts that pay. This Core has no provider of its own: it writes down what the bundle says
 * and asks nobody else.
 */

const REACH_MS = 5_000;
/** The server did not answer. Every other error is an answer. */
const SILENT = new Set(['provider.unreachable', 'provider.local_unreachable', 'provider.timeout']);

const partsOf = (modelId: string) => {
  const at = modelId.indexOf(':');
  return { connectionId: modelId.slice(0, at), slug: modelId.slice(at + 1) };
};
const secretOf = (ref: string) => ref.replace('secret://', '');
/** One account of the desktop is one credential here, whichever bundle names it. */
export const accountOf = ({
  modelId,
  credentialRef,
}: Pick<BundleModel, 'modelId'> & { credentialRef?: string | undefined }) =>
  `crd_${(credentialRef ? secretOf(credentialRef) : partsOf(modelId).connectionId).slice(4)}`;
const kindOf = ({ connection, credentialRef }: BundleModel) =>
  connection.kind === 'local' ? 'local' : credentialRef ? 'api-key' : 'none';

/** Asks the server of each connection once, without the key. */
export function reachableModels(net: Pick<ProviderNet, 'probe' | 'checkBaseUrl'>) {
  async function answers(model: BundleModel): Promise<boolean> {
    const { kind } = model.connection;
    const brand = ProviderBrandSchema.parse(model.connection.brand);
    const baseUrl = model.connection.baseUrl ?? BRANDS[brand].defaultBaseUrl;
    if (kind === 'acp' || baseUrl === null) return false;
    // This is the loopback of the desktop, and nothing leads there yet (package D1, L24b AC 109).
    if (kind === 'local' && net.checkBaseUrl(baseUrl, { hasKey: false }).loopback) return false;
    const target = {
      ...{ connectionId: partsOf(model.modelId).connectionId, brand },
      ...{ baseUrl, credentialId: null, secret: null },
      credentialKind: kind === 'local' ? ('local' as const) : ('none' as const),
    };
    try {
      await net.probe(target, { timeoutMs: REACH_MS });
      return true;
    } catch (error) {
      return !SILENT.has(asKodaError(error).code);
    }
  }
  return async (models: readonly BundleModel[]): Promise<ReadonlySet<string>> => {
    const asked = new Map<string, Promise<boolean>>();
    const found = await Promise.all(
      models.map(async (model) => {
        const { connectionId } = partsOf(model.modelId);
        const answer = asked.get(connectionId) ?? answers(model).catch(() => false);
        asked.set(connectionId, answer);
        return (await answer) ? [model.modelId] : [];
      }),
    );
    return new Set(found.flat());
  };
}

export function writeModels(
  k: Pick<Kernel, 'clock'>,
  tx: WriteTx,
  { prices }: RunBundleV1,
  chain: readonly BundleModel[],
): void {
  const now = k.clock.now();
  const at = { now };
  for (const { id, version, rule } of prices)
    // A rule never changes. A new price has a new id.
    tx.conn
      .prepare(
        `insert or ignore into price_rules
           (id, catalogue_key, version, effective_from, source, rule_json, created_at)
           values (?, ?, ?, 0, 'koda', ?, ?)`,
      )
      .run(id, id, version, JSON.stringify(rule), now);
  const priceOf = new Map(prices.map(({ id, modelId }) => [modelId, id]));
  // Backwards, so that the model that is asked first decides which account its connection uses.
  for (const model of [...chain].reverse()) {
    const { connectionId, slug } = partsOf(model.modelId);
    const { brand, label, baseUrl } = model.connection;
    const credential = accountOf(model);
    tx.conn
      .prepare(
        `insert into provider_connections
           (id, brand, name, base_url, enabled, models_synced_at, created_at, updated_at)
           values (@connectionId, @brand, @label, @baseUrl, 1, @now, @now, @now)
         on conflict (id) do update set brand = @brand, name = @label, base_url = @baseUrl,
           enabled = 1, updated_at = @now`,
      )
      .run({ ...at, connectionId, brand, label, baseUrl: baseUrl ?? null });
    tx.conn
      .prepare(
        `insert into provider_credentials
           (id, connection_id, kind, label, secret_id, status, created_at, updated_at)
           values (@credential, @connectionId, @kind, @label, @secret, 'ok', @now, @now)
         on conflict (id) do update set connection_id = @connectionId, kind = @kind,
           label = @label, secret_id = @secret, status = 'ok', last_error = null, updated_at = @now`,
      )
      .run({
        ...{ ...at, credential, connectionId, label, kind: kindOf(model) },
        secret: model.credentialRef ? secretOf(model.credentialRef) : null,
      });
    tx.conn
      .prepare('update provider_connections set default_credential_id = ? where id = ?')
      .run(credential, connectionId);
    tx.conn
      .prepare(
        `insert into models (id, connection_id, slug, catalogue_key, profile_json, profile_source,
           enabled, available, synced_at)
           values (@id, @connectionId, @slug, @price, @profile, 'catalogue', 1, 1, @now)
         on conflict (id) do update set catalogue_key = @price, profile_json = @profile,
           enabled = 1, available = 1, synced_at = @now`,
      )
      .run({
        ...{ ...at, id: model.modelId, connectionId, slug },
        price: priceOf.get(model.modelId) ?? null,
        profile: JSON.stringify(model.profile),
      });
  }
}

const Chain = z.array(
  z.strictObject({ role: z.string(), modelId: z.string(), credentialRef: z.string().optional() }),
);
const chainFrom = (stored: unknown) =>
  typeof stored === 'string' ? Chain.parse(JSON.parse(stored)) : [];

/**
 * The model policy of a host: the chain is the one of the bundle, without the hops that this
 * computer cannot reach. The desktop put a hop in only with the consent to cross, so it holds here.
 */
export function hostModelPolicy(db: Db, module: ModelPolicyModule): ModelPolicyModule {
  const chainOf = db.conn
    .prepare(
      `select l.models_json from runs r join link_runs l on l.run_id = r.root_run_id
        where r.id = ?`,
    )
    .pluck();
  const accountsOf = db.conn
    .prepare(
      `select l.models_json from link_runs l join runs r on r.id = l.run_id
        where r.agent_id = ? and l.models_json is not null order by l.run_seq desc limit 1`,
    )
    .pluck();
  return {
    ...module,
    // Two agents may pay for one connection with different accounts.
    pin(agentId, modelId) {
      const model = chainFrom(accountsOf.get(agentId)).find((one) => one.modelId === modelId);
      return model ? accountOf(model) : module.pin(agentId, modelId);
    },
    fallbacks(_agentId, runId) {
      return chainFrom(runId === undefined ? undefined : chainOf.get(runId))
        .filter(({ role }) => role === 'fallback')
        .map(({ modelId }) => ({ modelId, allowCrossing: true }));
    },
    policy: {
      ...module.policy,
      // Titles, summaries for a handoff and the care of memories are work of the desktop.
      resolveRole: (role, opts) =>
        role === 'title' || role === 'fast' ? null : module.policy.resolveRole(role, opts),
    },
  };
}
