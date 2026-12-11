import {
  agentRefsOverDb,
  createProviders,
  noCatalogue,
  noDefaultsHooks,
  noPrices,
  secretInfoOverDb,
  settingsOverRepo,
  unavailableNet,
  type CatalogueLookup,
  type DefaultsHooks,
  type PriceLookup,
  type ProviderNet,
  type Providers,
  type PullJobs,
} from '../../providers';
import type { Secrets } from '../../secrets';
import type { Storage } from '../../storage';
import type { Kernel } from './types';

/** Ports of packages A, C and D; absent until each lands, with the named defaults below. */
export interface ProvidersPeers {
  net?: ProviderNet;
  catalogue?: CatalogueLookup;
  prices?: PriceLookup;
  defaults?: DefaultsHooks;
}

/** `PullJobs` over storage's queue and runner (L04 §5.8: a pull is a job). */
function pullJobsOf(storage: Storage): PullJobs {
  return {
    enqueue: (input, tx) => storage.jobs.enqueue(input, tx),
    get: (id) => storage.jobs.get(id),
    snapshot: (id) => storage.jobs.snapshot(id),
    onChange: (listener) => storage.jobs.onChange(listener),
    register: (kind, handler) => storage.runner.register(kind, handler),
    poke: () => storage.runner.poke(),
  };
}

/**
 * M2 step 5 (breakdown §2.5): `core/providers`. Keys stay in the vault: the module only claims a
 * Secure Form into it and hands `secret://` references to provider-net (§4.1 rule 1).
 */
export function buildProviders(
  k: Kernel,
  deps: { secrets: Secrets; storage: Storage; peers?: ProvidersPeers },
): Providers {
  const { secrets } = deps;
  const vault = secrets.vault;
  const providers = createProviders({
    db: k.db,
    feed: k.feed,
    events: k.events,
    bus: k.domainBus,
    clock: k.clock,
    ids: k.ids,
    logger: k.logger,
    secrets: secrets.store,
    secretInfo: secretInfoOverDb({
      db: k.db,
      vaultUnlocked: () => vault.state() === 'unlocked',
      onUnlocked: (fn) => vault.onUnlocked(fn),
    }),
    net: deps.peers?.net ?? unavailableNet,
    catalogue: deps.peers?.catalogue ?? noCatalogue,
    prices: deps.peers?.prices ?? noPrices,
    agents: agentRefsOverDb({ db: k.db, feed: k.feed, clock: k.clock }),
    defaults: deps.peers?.defaults ?? noDefaultsHooks,
    jobs: pullJobsOf(deps.storage),
    settings: settingsOverRepo(k.settings),
  });
  providers.start({ safeMode: k.config.safeMode });
  k.bus.on('core.stopping', () => providers.stop());
  return providers;
}
