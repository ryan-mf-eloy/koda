import type { BudgetBasis } from '@koda/contracts/entities/guardrails';
import type { WriteTx } from '../../db';
import { addExtension } from './commands';
import type { BudgetsContext } from './context';
import { evaluateCall, spentIn, type EvaluationInputs } from './evaluate';
import type { BudgetsService } from './service';
import { evaluateReported } from './state';
import { DEFAULT_BUDGETS, type BudgetRow } from './store';

/**
 * The budget of a run that a desktop sent to this host (L09 §5.13 "Host runs"). The desktop counts
 * the budgets of the person, so here only the two amounts of the bundle hold, for the root run and
 * everything below it. The budgets of this Core's own database say nothing about such a run.
 */

export interface GivenCaps {
  /** Null limits nothing. */
  runCapMicroUsd: number | null;
  runCapTokens: number | null;
  /** What the whole tree may cost, whatever day it is. */
  periodCapMicroUsd: number | null;
  basis: BudgetBasis;
  /** What all runs that this host starts by itself may cost together (L24b §5.33.7). */
  periods?: readonly GivenPeriod[];
}
export interface GivenPeriod {
  scope: 'agent-day' | 'workspace-month';
  limitMicroUsd: number;
  spent: { billedMicro: number; equivalentMicro: number };
}
export type CapsOf = (rootRunId: string, agentId?: string) => GivenCaps | undefined;

const NOTHING = {
  ...{ billedMicro: 0, equivalentMicro: 0, unpricedRequests: 0, tokens: 0, estimatedRequests: 0 },
};

export function withGivenCaps(
  own: BudgetsService,
  ctx: Pick<BudgetsContext, 'cost' | 'spend' | 'extension'>,
  capsOf: CapsOf,
): BudgetsService {
  const rowOf = (caps: GivenCaps, of: Pick<BudgetRow, 'id' | 'scope'>, micro: number | null) => ({
    ...{ ...of, agentId: null, basis: caps.basis, warnRatio: 1, enabled: true },
    limitMicroUsd: micro ?? Number.POSITIVE_INFINITY,
    limitTokens: of.scope === 'run' ? caps.runCapTokens : null,
  });
  /** The tree, for both amounts. */
  const spent = (rootRunId: string) => ctx.spend?.spend({ scope: 'run', rootRunId }) ?? NOTHING;

  function inputsOf(caps: GivenCaps, rootRunId: string): EvaluationInputs {
    const { runCapMicroUsd, runCapTokens, periodCapMicroUsd } = caps;
    const totals = spent(rootRunId);
    const limited = runCapMicroUsd !== null || runCapTokens !== null;
    const shared = new Map<BudgetRow, typeof NOTHING>(
      (caps.periods ?? []).map(({ scope, limitMicroUsd, spent: so }) => [
        rowOf(caps, { id: DEFAULT_BUDGETS.agentDay.id, scope }, limitMicroUsd),
        { ...NOTHING, ...so },
      ]),
    );
    return {
      runBudget: limited ? rowOf(caps, DEFAULT_BUDGETS.run, runCapMicroUsd) : undefined,
      periodBudgets: [
        ...(periodCapMicroUsd === null
          ? []
          : [rowOf(caps, DEFAULT_BUDGETS.agentDay, periodCapMicroUsd)]),
        ...shared.keys(),
      ],
      extension: ctx.extension(rootRunId),
      spendOf: (row) => shared.get(row) ?? totals,
    };
  }

  return {
    ...own,
    evaluate(call) {
      const { rootRunId } = call;
      const caps = rootRunId === null ? undefined : capsOf(rootRunId, call.agentId);
      if (!caps || rootRunId === null) return own.evaluate(call);
      const inputs = inputsOf(caps, rootRunId);
      return call.externalRuntime ? evaluateReported(inputs) : evaluateCall(ctx.cost, call, inputs);
    },
    overLimit(run) {
      // `evaluate` knows the run and decides. The day of an agent is counted on the desktop.
      if (run.rootRunId === undefined || ctx.cost.isLocal(run.modelId)) return false;
      const caps = capsOf(run.rootRunId, run.agentId);
      if (!caps) return own.overLimit(run);
      const { basis, periodCapMicroUsd: cap } = caps;
      const left = (caps.periods ?? []).map(
        ({ limitMicroUsd, spent: so }) => limitMicroUsd - spentIn(basis, { ...NOTHING, ...so }),
      );
      if (cap !== null) left.push(cap - spentIn(basis, spent(run.rootRunId)));
      return left.some((amount) => amount <= 0 || (run.projectedMicro ?? 0) > amount);
    },
    /** Nobody here is told how much of a budget is used. The desktop says that. */
    onUsageRecorded: () => undefined,
    extendRun(run, tx: WriteTx) {
      const caps = capsOf(run.rootRunId);
      if (!caps) return own.extendRun(run, tx);
      addExtension(tx, run.rootRunId, {
        extraMicroUsd: caps.runCapMicroUsd ?? 0,
        extraTokens: caps.runCapTokens ?? 0,
      });
    },
  };
}
