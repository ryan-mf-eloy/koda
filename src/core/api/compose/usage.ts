import type { CatalogueModule } from '../../catalogue';
import type { Providers } from '../../providers';
import {
  createUsageLedger,
  type LocalModels,
  type PriceRules,
  type UsageLedger,
} from '../../usage';
import type { Late } from './late';
import type { Kernel } from './types';

/**
 * The ledger prices by model id; the catalogue answers by catalogue key. The providers directory
 * resolves one to the other: a model without a row or a catalogue key is unpriced (`null`), as is
 * a draft's 1-token test (its model id is the bare slug).
 */
export function priceRulesOf(
  catalogue: Pick<CatalogueModule, 'priceRules'>,
  providers: Late<Pick<Providers, 'directory'>>,
): PriceRules {
  return {
    priceRuleAt(modelId, at) {
      const key = providers.get().directory.model(modelId)?.catalogueKey ?? null;
      if (key === null) return null;
      const version = catalogue.priceRules.priceRuleAt(key, at);
      return version ? { id: version.id, version: version.version, rule: version.rule } : null;
    },
  };
}

/** A model is local when its connection's default credential is a local server (L04 §5.7). */
export function localModelsOf(providers: Late<Pick<Providers, 'directory'>>): LocalModels {
  return {
    isLocal(modelId) {
      const { directory } = providers.get();
      const model = directory.model(modelId);
      if (!model) return false;
      return directory.connection(model.connectionId)?.defaultCredentialKind === 'local';
    },
  };
}

/**
 * Step 3 of the M2 breakdown §2.5 (L21): the ledger's write path, priced by the catalogue's rules
 * through the providers directory (step 5, late). The zone is the `timezone` setting read at each
 * insert (`auto` = the machine's). L07's estimator is M3 and keeps its absent default.
 */
export function buildUsage(
  k: Kernel,
  deps: { catalogue: CatalogueModule; providers: Late<Providers> },
): UsageLedger {
  const ledger = createUsageLedger({
    db: k.db,
    feed: k.feed,
    clock: k.clock,
    ids: k.ids,
    logger: k.logger,
    domainBus: k.domainBus,
    priceRules: priceRulesOf(deps.catalogue, deps.providers),
    localModels: localModelsOf(deps.providers),
    timezone: () => {
      const value = k.settings.get('timezone');
      return typeof value === 'string' ? value : 'auto';
    },
  });
  // The pending coalesced `usage` feed row is written before the database closes.
  k.bus.on('core.stopping', () => ledger.close());
  return ledger;
}
