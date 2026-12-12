import type { GuardrailsState } from '@koda/contracts/entities/guardrails';
import { optionalKey, result } from '../kernel';
import type { MockContext, MockHandlers } from './types';

/** L09 §3.3 setting defaults (`guardrails.approvalExpiry.*`, `guardrails.limits.*`). */
const LIMITS: GuardrailsState['limits'] = {
  attendedMinutes: 1_440,
  unattendedMinutes: 30,
  remoteCallMinutes: 10,
  unattendedWallMinutes: 30,
  identicalCalls: 3,
  repeatedCallResults: 3,
  consecutiveFailures: 10,
};

/**
 * `guardrails.state` of the mock Core: the kill switch it simulates; a browser has no sandbox
 * (`not_applicable`) and nothing to review.
 */
function state(ctx: MockContext): GuardrailsState {
  const engaged = ctx.sim.runs.killSwitch;
  return {
    killSwitch: {
      engaged,
      engagedAt: ctx.sim.runs.killSwitchAt,
      engagedBy: engaged ? ('local-desktop' as GuardrailsState['killSwitch']['engagedBy']) : null,
    },
    sandbox: [
      {
        target: 'local',
        status: 'not_applicable',
        reasonKey: null,
        allowUnsandboxed: false,
        acknowledged: false,
      },
    ],
    limits: LIMITS,
    integrity: { reviewPending: false, resets: [], anchorUnconfirmed: null },
  };
}

function changed(ctx: MockContext): number {
  ctx.kernel.change('guardrails', null);
  return ctx.kernel.change('status', null);
}

export const guardrailHandlers: MockHandlers = {
  'guardrails.state': (_input, ctx) => state(ctx),
  'guardrails.engageKillSwitch': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'guardrails.engageKillSwitch', () => {
      if (!ctx.sim.runs.killSwitch) ctx.sim.runs.engageKillSwitch();
      return result(state(ctx), changed(ctx));
    }),
  'guardrails.releaseKillSwitch': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'guardrails.releaseKillSwitch', () => {
      ctx.sim.runs.releaseKillSwitch();
      return result(state(ctx), changed(ctx));
    }),
};
