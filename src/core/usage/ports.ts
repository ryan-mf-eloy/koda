import type { PriceRule, PriceRuleRef } from '@koda/contracts/entities/price';
import type { UsageCounts, UsageEventInput } from '@koda/contracts/entities/usage';
import type { WriteTx } from '../db';

/**
 * Ports of the usage ledger's write path (L21 §3 internal ports, §5.1–§5.3, §5.6, §5.8). M2 has
 * no RPC here: reports, `spend`, `dailySpend` and `mirror` arrive at M3, M8 and M10.
 */

// ---------------------------------------------------------------------------------------------
// Offered

/** What `record` did with one usage report. */
export interface RecordResult {
  /** The row's id: the new one, or the stored row's when the key was a replay. */
  usageEventId: string;
  /** `false` when a row with the same `idempotency_key` already existed (replay, L21 §5.2). */
  recorded: boolean;
}

/** The ledger port other modules call (L21 §3). */
export interface UsageLedger {
  /**
   * Validates and appends one ledger row and its `usage_hourly` projection in one transaction
   * (in `tx` when given, else its own); a replayed `idempotencyKey` changes nothing. After the
   * commit it emits `usage.recorded` and marks the `usage` topic (coalesced to 1 per second).
   * `purpose` is required by the type (L21 §5.1, AC 2).
   */
  record(event: UsageEventInput, tx?: WriteTx): RecordResult;
  /**
   * L21 §5.3 applied to `inputTokens` and `maxOutputTokens` (no cache) at the current price rule
   * (§5.4): `null` when the model has no price, 0 for a local model.
   */
  maxNextCallCost(
    modelId: string,
    inputTokens: number,
    maxOutputTokens: number,
  ): { micro: number | null };
  /** Publishes a pending coalesced `usage` topic change and cancels its timer. */
  close(): void;
}

// ---------------------------------------------------------------------------------------------
// Needed

/** A price rule as the ledger snapshots it (L04 §2.5; `(id, version)` go on the row). */
export interface PricedRule extends PriceRuleRef {
  rule: PriceRule;
}

/** The narrow slice of catalogue's `PriceRules` the ledger reads (L04 §3 `priceRuleAt`). */
export interface PriceRules {
  /** The newest rule for the model with `effective_from ≤ at`, `null` when it has no price. */
  priceRuleAt(modelId: string, at: number): PricedRule | null;
}

/** Whether a model runs on this machine or the LAN (`maxNextCallCost` is 0 for those). */
export interface LocalModels {
  isLocal(modelId: string): boolean;
}

/**
 * L07's token count of a call that returned no usage (L21 §5.8): the provider count or the
 * calibrated estimator. `null` when nothing can be counted.
 */
export interface UsageEstimator {
  estimate(event: UsageEventInput): UsageCounts | null;
}

/** The workspace `timezone` setting (L26 §5.5): `auto` or an IANA zone, read at each insert. */
export type TimezoneSetting = () => string;
