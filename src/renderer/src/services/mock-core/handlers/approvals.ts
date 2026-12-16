import type { ApprovalAnswer } from '@koda/contracts/entities/approval';
import { fail, optionalKey, result, str } from '../kernel';
import { saveRule } from './rules';
import type { MockContext, MockHandlers } from './types';

/** `approvals.answer` (L09 §5.8): resumes the scripted run that asked. */
function answer(input: Record<string, unknown>, ctx: MockContext) {
  const id = str(input, 'approvalId');
  const { approval, changed } = ctx.sim.approvals.answer(
    id,
    str(input, 'answer') as ApprovalAnswer,
  );
  if (
    changed &&
    approval.answer === 'always-allow' &&
    approval.proposedRule &&
    ctx.state.vault.state === 'unlocked'
  ) {
    const created = saveRule(ctx, approval.proposedRule, undefined, 'approval');
    approval.ruleId = created.value.id;
  }
  if (changed && approval.runId) ctx.sim.runs.player(approval.runId)?.answered(approval);
  return result({ ...approval, ruleCreated: approval.ruleId !== null }, ctx.kernel.head);
}

/** The mock never expires an approval, so retry and continue-without have nothing to act on. */
function notExpired(input: Record<string, unknown>, ctx: MockContext): never {
  const approval = ctx.sim.approvals.get(str(input, 'approvalId'));
  if (ctx.sim.runs.killSwitch) fail('guardrail.killed');
  fail('approval.not_expired', approval.id);
}

export const approvalHandlers: MockHandlers = {
  'approvals.list': (input, ctx) => {
    const state = typeof input.state === 'string' ? input.state : 'pending';
    const items = ctx.sim.approvals
      .list()
      .filter(
        (row) =>
          row.state === state &&
          (input.kind === undefined || row.kind === input.kind) &&
          (input.sessionId === undefined || row.sessionId === input.sessionId),
      );
    return { items: items.slice(0, 200), nextCursor: null };
  },
  'approvals.get': (input, ctx) => ctx.sim.approvals.get(str(input, 'approvalId')),
  // Idempotent per (approvalId, answer) without a key too (L09 AC 15).
  'approvals.answer': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'approvals.answer', () => answer(input, ctx)),
  'approvals.retry': notExpired,
  'approvals.continueWithout': notExpired,
};
