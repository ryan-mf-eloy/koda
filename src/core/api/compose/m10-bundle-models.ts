import { ProviderBrandSchema } from '@koda/contracts/entities/provider';
import type { BundleModel, RunBundleV1 } from '@koda/contracts/link/run-bundle';
import { BRANDS } from '@koda/contracts/providers/brands';
import type { CatalogueModule } from '../../catalogue';
import { KodaError, type Clock } from '../../kernel';
import type { ModelPolicyModule } from '../../model-policy';
import type {
  ConnectionInfo,
  CredentialInfo,
  ModelInfo,
  ProviderNet,
  Providers,
} from '../../providers';
import { late } from './late';
import { routeCredential } from './runner-routing';
import { priceRulesOf } from './usage';

/**
 * The models that a run may use on a host, with their prices and the names of the keys (L24b
 * §5.15). It is the chain of this desktop: a hop to another connection, or to a source that costs
 * money, is in it only with the consent of the agent.
 */

/**
 * Whether the agent program of a vendor has a login on that host (L24b §5.31). A host with a Core
 * runs none yet. Package D1 asks `hostlink.runtimes.list` here.
 */
export type SignedIn = (hostId: string, runtime: string) => boolean;
export const noneSignedIn: SignedIn = () => false;

/** Where the calls to a model go. */
export function originOfModel(
  net: Pick<ProviderNet, 'keyOrigin'>,
  { modelId, connection }: Pick<BundleModel, 'modelId' | 'connection'>,
): string {
  const brand = ProviderBrandSchema.parse(connection.brand);
  const baseUrl = connection.baseUrl ?? BRANDS[brand].defaultBaseUrl;
  if (baseUrl === null) throw new KodaError('provider.invalid_url');
  return net.keyOrigin({
    ...{ connectionId: modelId.slice(0, modelId.indexOf(':')), brand, baseUrl },
    ...{ credentialId: null, secret: null, credentialKind: 'api-key' },
  });
}

type Parts = Pick<RunBundleV1, 'models' | 'blockedModels' | 'prices' | 'credentialRefs'>;

export interface BundleModelsDeps {
  clock: Clock;
  providers: Pick<Providers, 'directory' | 'selection' | 'cooldowns'>;
  policy: Pick<ModelPolicyModule, 'pin' | 'fallbacks' | 'policy'>;
  catalogue: Pick<CatalogueModule, 'priceRules'>;
  signedIn: SignedIn;
}

export function bundleModels(deps: BundleModelsDeps) {
  const { clock, providers, policy, catalogue, signedIn } = deps;
  const { directory, cooldowns } = providers;
  const known = late<Pick<Providers, 'directory'>>('providers');
  known.set(providers);
  const prices = priceRulesOf(catalogue, known);

  /** A model without a key that works now is no hop. */
  function usable(agentId: string, modelId: string) {
    const model = directory.model(modelId);
    const connection = model && directory.connection(model.connectionId);
    if (!model?.enabled || !model.available || !connection?.enabled) return undefined;
    const tried = new Set<string>();
    let first:
      { model: ModelInfo; connection: ConnectionInfo; credential: CredentialInfo } | undefined;
    // Another key of the connection may have something to give while this one has not.
    for (;;) {
      const credential = routeCredential(providers, policy, agentId, modelId, tried);
      if (!credential) return first && { ...first, cooling: true };
      const found = { model, connection, credential };
      if (cooldowns.until(modelId, credential.id) === null) return { ...found, cooling: false };
      first ??= found;
      tried.add(credential.id);
    }
  }
  type Usable = NonNullable<ReturnType<typeof usable>>;

  const kindOf = ({ connection }: Usable, { kind }: CredentialInfo) =>
    kind === 'local' ? 'local' : connection.brand === 'custom' ? 'custom' : 'catalog';

  function entry(role: BundleModel['role'], hop: Usable): BundleModel {
    const { model, connection, credential } = hop;
    const ref = credential.kind === 'api-key' ? credential.secret : null;
    return {
      ...{ role, modelId: model.id, profile: model.profile },
      connection: {
        ...{ kind: kindOf(hop, credential), brand: connection.brand, label: connection.name },
        ...(connection.baseUrl === null ? {} : { baseUrl: connection.baseUrl }),
      },
      ...(ref ? { credentialRef: ref } : {}),
    };
  }

  /**
   * The models from the first one that has something to give. When none has, the host asks the first
   * one and waits as this desktop would.
   */
  const ready = (chain: Usable[]) => {
    const open = chain.filter(({ cooling }) => !cooling);
    return open.length ? open : chain;
  };

  return (agentId: string, modelId: string, hostId: string): Parts => {
    const primary = usable(agentId, modelId);
    if (!primary) throw new KodaError('model.unavailable');
    const from = { modelId, credentialId: primary.credential.id };
    const chain = new Map([[modelId, primary]]);
    const blocked = new Set<string>();
    for (const { modelId: id, allowCrossing } of policy.fallbacks(agentId)) {
      const runtime = directory.model(id)?.profile.runtime;
      const hop = chain.has(id) ? undefined : usable(agentId, id);
      const credentialId = hop?.credential.id ?? policy.pin(agentId, id);
      const crosses = policy.policy.isCrossingHop(from, { modelId: id, credentialId });
      if (runtime === undefined || chain.has(id) || (crosses && !allowCrossing)) continue;
      if (runtime !== 'native' && !signedIn(hostId, runtime)) blocked.add(id);
      else if (hop) chain.set(id, hop);
    }
    const models = ready([...chain.values()]).map((hop, i) =>
      entry(i === 0 ? 'primary' : 'fallback', hop),
    );
    const refs = new Set(models.flatMap(({ credentialRef: ref }) => (ref ? [ref] : [])));
    return {
      models,
      ...(blocked.size ? { blockedModels: [...blocked] } : {}),
      prices: models.flatMap(({ modelId: id }) => {
        const price = prices.priceRuleAt(id, clock.now());
        return price ? [{ ...price, modelId: id }] : [];
      }),
      credentialRefs: [...refs].map((ref) => ({ ref, kind: 'provider' as const })),
    };
  };
}
