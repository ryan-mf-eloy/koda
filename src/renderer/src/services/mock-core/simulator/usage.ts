import type { RunView } from '@koda/contracts/entities/session';
import type { TodayUsage, UsageSource } from '@koda/contracts/entities/usage';
import { computeCost, ZERO_COUNTS } from '@koda/contracts/lib/usage-cost';
import type { MockState } from '../state';
import type { MockModel } from '../providers-state';
import { selectedCredential } from './credential-holds';
import type { ScriptTurn } from './scripts';

type Usage = NonNullable<ScriptTurn['usage']>;

/** A missing source contributes zero. A source with only unknown charges contributes null. */
class Charges {
  private billed?: number | null;
  private equivalent?: number | null;

  add(source: UsageSource, micro: number | null) {
    if (source === 'local') return;
    const key = source === 'api' ? 'billed' : 'equivalent';
    if (micro !== null) this[key] = (this[key] ?? 0) + micro;
    else if (this[key] === undefined) this[key] = null;
  }

  values() {
    return {
      billedMicro: this.billed === undefined ? 0 : this.billed,
      equivalentMicro: this.equivalent === undefined ? 0 : this.equivalent,
    };
  }
}

interface ModelTotals {
  label: string;
  tokens: number;
  charges: Charges;
}

/** Snapshot each scripted call at its current price (L21 §5.3). A later override is prospective. */
export class MockUsage {
  private input = 0;
  private output = 0;
  private requests = 0;
  private cliTurns = 0;
  private estimates = 0;
  private cached = 0;
  private unpriced = 0;
  private readonly charges = new Charges();
  private readonly models = new Map<string, ModelTotals>();

  constructor(private readonly state: MockState) {}

  private source(model: MockModel | undefined, agentId: string): UsageSource {
    if (!model) return 'api';
    const kind = selectedCredential(this.state, agentId, model.connectionId)?.kind;
    if (kind === 'local' || model.profile.tier === 'local') return 'local';
    return kind === 'cli' ? 'subscription' : 'api';
  }

  private cost(model: MockModel | undefined, source: UsageSource, usage: Usage, tokens: number) {
    if (source === 'local') return 0;
    if (usage.costUsd !== undefined) {
      const micro = Math.round(usage.costUsd * 1_000_000);
      return Number.isSafeInteger(micro) ? micro : null;
    }
    // A provider rejection before any response has a known cost even without a rule.
    if (tokens === 0 && !usage.estimated) return 0;
    const rule = model && this.state.providers.currentPrice(model);
    if (!rule) return null;
    const counts = {
      ...ZERO_COUNTS,
      input: usage.input,
      output: usage.output,
      cacheRead: usage.cacheRead ?? 0,
      cacheWrite5m: usage.cacheWrite ?? 0,
    };
    return computeCost(counts, {}, rule).micro;
  }

  record({ modelId, agentId, runtime }: RunView, usage: ScriptTurn['usage']): void {
    if (!usage) return;
    const model = this.state.providers.models.find((row) => row.id === modelId);
    const cached = (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0);
    const tokens = usage.input + cached + usage.output;
    const source = this.source(model, agentId);
    const micro = this.cost(model, source, usage, tokens);
    this.input += usage.input;
    this.output += usage.output;
    this.requests += 1;
    if (runtime !== 'native') this.cliTurns++;
    this.cached += cached;
    if (usage.estimated) this.estimates++;
    if (micro === null) this.unpriced++;
    this.charges.add(source, micro);
    const row = this.models.get(modelId) ?? {
      label: model?.profile.name ?? modelId.split(':').pop() ?? modelId,
      tokens: 0,
      charges: new Charges(),
    };
    row.tokens += tokens;
    row.charges.add(source, micro);
    this.models.set(modelId, row);
  }

  today(): TodayUsage {
    const total = this.input + this.cached + this.output;
    const top = [...this.models.entries()]
      .sort(([a, x], [b, y]) => y.tokens - x.tokens || a.localeCompare(b))
      .slice(0, 3)
      .map(([modelId, row]) => ({
        modelId,
        label: row.label,
        tokens: row.tokens,
        ...row.charges.values(),
        share: total > 0 ? row.tokens / total : 0,
      }));
    return {
      inputTokens: this.input,
      outputTokens: this.output,
      cachedTokens: this.cached,
      tokens: total,
      requests: this.requests,
      cliTurns: this.cliTurns,
      ...this.charges.values(),
      unpricedRequests: this.unpriced,
      estimatedRequests: this.estimates,
      topModels: top,
    };
  }
}
