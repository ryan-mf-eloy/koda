import { createUsageLedger, type PriceRules, type UsageLedger } from '../../usage';
import type { Kernel } from './types';

/** No price is known until catalogue (package A) supplies its `PriceRules`: rows stay unpriced. */
const NO_PRICES: PriceRules = { priceRuleAt: () => null };

/**
 * Step 3 of the M2 breakdown §2.5 (L21): the ledger's write path. `PriceRules` comes from
 * catalogue (step 2); until it is wired every row is honestly unpriced (`cost_micro = null`). The
 * zone is the `timezone` setting read at each insert (`auto` = the machine's). L07's estimator
 * (M3) and the local-model check (providers, step 5) keep their absent defaults.
 */
export function buildUsage(k: Kernel, deps: { priceRules?: PriceRules } = {}): UsageLedger {
  const ledger = createUsageLedger({
    db: k.db,
    feed: k.feed,
    clock: k.clock,
    ids: k.ids,
    logger: k.logger,
    domainBus: k.domainBus,
    priceRules: deps.priceRules ?? NO_PRICES,
    timezone: () => {
      const value = k.settings.get('timezone');
      return typeof value === 'string' ? value : 'auto';
    },
  });
  // The pending coalesced `usage` feed row is written before the database closes.
  k.bus.on('core.stopping', () => ledger.close());
  return ledger;
}
