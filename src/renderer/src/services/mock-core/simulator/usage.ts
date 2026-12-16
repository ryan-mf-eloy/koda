import type { ScriptTurn } from './scripts';
import type { TodayUsage } from '@koda/contracts/entities/usage';

interface ModelTotals {
  tokens: number;
}

/**
 * Today's usage of the mock Core (`usage.today`, L21 §3): the token counts of the scripted runs'
 * fixture usage. As the real Core answers (L21 §5.3): a day with no request is 0 money, and a day
 * whose requests are all unpriced (the mock has no prices) is unknown (`null`).
 */
export class MockUsage {
  private input = 0;
  private output = 0;
  private requests = 0;
  private estimates = 0;
  private cached = 0;
  private readonly models = new Map<string, ModelTotals>();

  record(modelId: string, usage: ScriptTurn['usage']): void {
    if (!usage) return;
    this.input += usage.input;
    this.output += usage.output;
    this.requests += 1;
    this.cached += usage.cached ?? 0;
    if (usage.estimated) this.estimates++;
    const row = this.models.get(modelId) ?? { tokens: 0 };
    row.tokens += usage.input + usage.output;
    this.models.set(modelId, row);
  }

  get tokens(): number {
    return this.input + this.output;
  }

  today(): TodayUsage {
    const total = this.tokens;
    const top = [...this.models.entries()]
      .sort((a, b) => b[1].tokens - a[1].tokens)
      .slice(0, 3)
      .map(([modelId, row]) => ({
        modelId,
        label: modelId.split(':').pop() ?? modelId,
        tokens: row.tokens,
        billedMicro: null,
        equivalentMicro: null,
        share: total > 0 ? row.tokens / total : 0,
      }));
    return {
      inputTokens: this.input,
      outputTokens: this.output,
      cachedTokens: this.cached,
      tokens: total,
      requests: this.requests,
      cliTurns: 0,
      billedMicro: this.requests === 0 ? 0 : null,
      equivalentMicro: this.requests === 0 ? 0 : null,
      unpricedRequests: this.requests,
      estimatedRequests: this.estimates,
      topModels: top,
    };
  }
}
