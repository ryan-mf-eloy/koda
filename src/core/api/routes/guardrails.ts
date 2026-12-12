import type { IntegrityFacade } from '../../secrets';
import { notImplemented, type Implementer } from './shared';

export type { IntegrityFacade };

/**
 * Packages G, A, P and M (L09 M3): `guardrails.*` and `approvals.*`, served by `core/guardrails`
 * (`setAllowUnsandboxed` by P's sandbox, `reviewIntegrity` by M's row MAC). Frozen as
 * `rpc.not_found` stubs; each package replaces its own procedures and adds its facade to
 * `ModuleFacades` in `router.ts` (see m3-team-brief for the split).
 */
export function guardrailsRoutes(os: Implementer, integrity?: IntegrityFacade) {
  const g = os.guardrails;
  const a = os.approvals;
  return {
    guardrails: {
      state: g.state.handler(notImplemented('guardrails.state')),
      rules: g.rules.handler(notImplemented('guardrails.rules')),
      egress: g.egress.handler(notImplemented('guardrails.egress')),
      budgets: g.budgets.handler(notImplemented('guardrails.budgets')),
      enforcement: g.enforcement.handler(notImplemented('guardrails.enforcement')),
      explain: g.explain.handler(notImplemented('guardrails.explain')),
      audit: g.audit.handler(notImplemented('guardrails.audit')),
      createRule: g.createRule.handler(notImplemented('guardrails.createRule')),
      updateRule: g.updateRule.handler(notImplemented('guardrails.updateRule')),
      deleteRule: g.deleteRule.handler(notImplemented('guardrails.deleteRule')),
      confirmRule: g.confirmRule.handler(notImplemented('guardrails.confirmRule')),
      addEgressHost: g.addEgressHost.handler(notImplemented('guardrails.addEgressHost')),
      removeEgressHost: g.removeEgressHost.handler(notImplemented('guardrails.removeEgressHost')),
      setBudget: g.setBudget.handler(notImplemented('guardrails.setBudget')),
      removeBudget: g.removeBudget.handler(notImplemented('guardrails.removeBudget')),
      setLimits: g.setLimits.handler(notImplemented('guardrails.setLimits')),
      setAllowUnsandboxed: g.setAllowUnsandboxed.handler(
        notImplemented('guardrails.setAllowUnsandboxed'),
      ),
      clearFileTaint: g.clearFileTaint.handler(notImplemented('guardrails.clearFileTaint')),
      engageKillSwitch: g.engageKillSwitch.handler(notImplemented('guardrails.engageKillSwitch')),
      releaseKillSwitch: g.releaseKillSwitch.handler(
        notImplemented('guardrails.releaseKillSwitch'),
      ),
      // Package M (L09 §5.19, L03 §5.14 item 4).
      reviewIntegrity: integrity
        ? g.reviewIntegrity.handler(({ input, context }) =>
            integrity.reviewIntegrity(input, context.principal),
          )
        : g.reviewIntegrity.handler(notImplemented('guardrails.reviewIntegrity')),
    },
    approvals: {
      list: a.list.handler(notImplemented('approvals.list')),
      get: a.get.handler(notImplemented('approvals.get')),
      answer: a.answer.handler(notImplemented('approvals.answer')),
      retry: a.retry.handler(notImplemented('approvals.retry')),
      continueWithout: a.continueWithout.handler(notImplemented('approvals.continueWithout')),
    },
  };
}
