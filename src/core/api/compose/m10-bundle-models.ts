import { ProviderBrandSchema } from '@koda/contracts/entities/provider';
import type { BundleModel, RunBundleV1 } from '@koda/contracts/link/run-bundle';
import { BRANDS } from '@koda/contracts/providers/brands';
import type { CatalogueModule } from '../../catalogue';
import { KodaError, type Clock } from '../../kernel';
import type { ModelPolicyModule } from '../../model-policy';
import type { CredentialInfo, ProviderNet, Providers } from '../../providers';
import { late } from './late';
import { routeCredential } from './runner-routing';
import { priceRulesOf } from './usage';

/**
 * The models that a run may use on a host, with their prices and the names of the keys (L24b
 * §5.15). It is the chain of this desktop: a hop to another connection, or to a source that costs
 * money, is in it only with the consent of the agent.
 */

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

type Parts = Pick<RunBundleV1, 'models' | 'prices' | 'credentialRefs'>;

export interface BundleModelsDeps {
  clock: Clock;
  providers: Pick<Providers, 'directory' | 'selection'>;
  policy: Pick<ModelPolicyModule, 'pin' | 'fallbacks' | 'policy'>;
  catalogue: Pick<CatalogueModule, 'priceRules'>;
}

export function bundleModels({ clock, providers, policy, catalogue }: BundleModelsDeps) {
  const { directory } = providers;
  const known = late<Pick<Providers, 'directory'>>('providers');
  known.set(providers);
  const prices = priceRulesOf(catalogue, known);

  /** A model without a key that works now is no hop. */
  function usable(agentId: string, modelId: string) {
    const model = directory.model(modelId);
    const connection = model && directory.connection(model.connectionId);
    if (!model?.enabled || !model.available || !connection?.enabled) return undefined;
    const credential = routeCredential(providers, policy, agentId, modelId);
    return credential ? { model, connection, credential } : undefined;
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

  return (agentId: string, modelId: string): Parts => {
    const primary = usable(agentId, modelId);
    if (!primary) throw new KodaError('model.unavailable');
    const from = { modelId, credentialId: primary.credential.id };
    const fallbacks = policy.fallbacks(agentId).flatMap(({ modelId: id, allowCrossing }) => {
      const hop = id === modelId ? undefined : usable(agentId, id);
      if (hop?.model.profile.runtime !== 'native') return [];
      const to = { modelId: id, credentialId: hop.credential.id };
      return allowCrossing || !policy.policy.isCrossingHop(from, to) ? [hop] : [];
    });
    const models = [
      entry('primary', primary),
      ...[...new Map(fallbacks.map((hop) => [hop.model.id, hop])).values()].map((hop) =>
        entry('fallback', hop),
      ),
    ];
    const refs = new Set(models.flatMap(({ credentialRef: ref }) => (ref ? [ref] : [])));
    return {
      models,
      prices: models.flatMap(({ modelId: id }) => {
        const price = prices.priceRuleAt(id, clock.now());
        return price ? [{ ...price, modelId: id }] : [];
      }),
      credentialRefs: [...refs].map((ref) => ({ ref, kind: 'provider' as const })),
    };
  };
}
