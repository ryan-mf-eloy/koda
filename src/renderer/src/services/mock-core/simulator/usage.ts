import type { TodayUsage } from '@koda/contracts/entities/usage';

interface ModelTotals {
  tokens: number;
}

/**
 * Today's usage of the mock Core (`usage.today`, L21 §3): the token counts of the scripted runs'
 * fixture usage. Money is unknown (`null`): the mock has no prices, and the desktop never runs it.
 */
export class MockUsage {
  private input = 0;
  private output = 0;
  private requests = 0;
  private readonly models = new Map<string, ModelTotals>();

  record(modelId: string, usage: { input: number; output: number } | undefined): void {
    if (!usage) return;
    this.input += usage.input;
    this.output += usage.output;
    this.requests += 1;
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
      cachedTokens: 0,
      tokens: total,
      requests: this.requests,
      cliTurns: 0,
      billedMicro: null,
      equivalentMicro: null,
      unpricedRequests: this.requests,
      estimatedRequests: 0,
      topModels: top,
    };
  }
}
