import type { Clock, DomainBus, IdGenerator, Logger } from '../kernel';
import type { ChangeFeed, Db, KernelMeta } from '../db';
import { bootCatalogue } from './boot';
import { createEffort } from './effort';
import { createCatalogueApi, type CatalogueApi } from './facade';
import { createUserOverrides } from './overrides';
import { parsePlans, type BundledPlan } from './plans';
import type {
  Catalogue,
  CatalogueFetch,
  CatalogueSettings,
  Effort,
  ModelDirectory,
  PriceRules,
  Resources,
} from './ports';
import { createPriceRuleStore } from './price-rules';
import { createCatalogueReader, type CatalogueState } from './reader';
import { createRefresher, type RefreshOutcome } from './refresh';
import { createRefreshScheduler } from './scheduler';
import { createSnapshotStore } from './snapshot-store';

/**
 * The catalogue module (L04 §2.4–§2.6, §5.3, §5.6): built at compose step 2 (M2 breakdown §2.5).
 * Construction loads the snapshots synchronously; `start()` begins the background refresh (never
 * in safe mode) and `stop()` ends it.
 */

export interface CatalogueDeps {
  db: Db;
  feed: ChangeFeed;
  meta: KernelMeta;
  clock: Clock;
  ids: IdGenerator;
  logger: Logger;
  domainBus: DomainBus;
  resources: Resources;
  fetch: CatalogueFetch;
  settings: CatalogueSettings;
  directory: ModelDirectory;
}

export interface CatalogueModule {
  catalogue: Catalogue;
  priceRules: PriceRules;
  effort: Effort;
  /** The handlers of `routes/catalogue.ts`. */
  api: CatalogueApi;
  /** `resources/plans.json` (L04 §2.8), for the credential dialog's pre-fill. */
  plans(): readonly BundledPlan[];
  /** One refresh now (`providers.refreshCatalogue` and the scheduler). */
  refresh(): Promise<RefreshOutcome>;
  start(): void;
  stop(): void;
}

export function createCatalogue(deps: CatalogueDeps): CatalogueModule {
  const { db, clock, logger, domainBus } = deps;
  const snapshots = createSnapshotStore(db);
  const priceRules = createPriceRuleStore({ db, ids: deps.ids, clock });
  const userOverrides = createUserOverrides(db);
  const booted = bootCatalogue({
    db,
    clock,
    logger,
    resources: deps.resources,
    snapshots,
    priceRules,
  });
  for (const version of booted.added) {
    domainBus.emit('price_rule.added', { priceRuleId: version.id, version: version.version });
  }
  let state: CatalogueState = booted.state;
  const reader = createCatalogueReader({ state: () => state, priceRules, userOverrides });
  const refresh = createRefresher({
    db,
    feed: deps.feed,
    meta: deps.meta,
    clock,
    logger,
    domainBus,
    fetch: deps.fetch,
    settings: deps.settings,
    snapshots,
    priceRules,
    reader,
    state: () => state,
    swap: (next) => {
      state = next;
    },
  });
  const scheduler = createRefreshScheduler({
    clock,
    logger,
    meta: deps.meta,
    settings: deps.settings,
    refresh,
  });
  const plans = parsePlans(deps.resources.read('plans.json'));
  const api = createCatalogueApi({
    db,
    feed: deps.feed,
    clock,
    domainBus,
    directory: deps.directory,
    reader,
    priceRules,
    userOverrides,
    refresh,
  });
  return {
    catalogue: {
      lookup: reader.lookup,
      brandModels: reader.brandModels,
      profile: reader.profile,
      onRefreshed: reader.onRefreshed,
    },
    priceRules: { priceRuleAt: priceRules.priceRuleAt, current: priceRules.current },
    effort: createEffort(),
    api,
    plans: () => plans,
    refresh,
    start: () => scheduler.start(),
    stop: () => scheduler.stop(),
  };
}
