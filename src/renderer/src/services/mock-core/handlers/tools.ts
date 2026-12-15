import type { MessageBlockEntity } from '@koda/contracts/entities/message-blocks';
import { fail, optionalKey, record, result, str } from '../kernel';
import type { MockContext, MockHandlers } from './types';

type Form = Extract<MessageBlockEntity, { type: 'form' }>;

/** A required field with no value is `tool.input_invalid` (L08 §3). */
function missing(form: Form, values: Record<string, unknown>): boolean {
  return form.fields.some((field) => {
    if (!field.required || field.kind === 'toggle') return false;
    const value = values[field.id];
    return value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
  });
}

/**
 * `toolInputs.answer` (L08 §3): answers the decision or form an agent asked (`dec_`, `frm_`). The
 * mock plays no agent that asks, so the requests are the fixture transcripts' own blocks; the
 * first answer wins and the block comes back resolved through `message.block_updated`.
 */
function answer(input: Record<string, unknown>, ctx: MockContext) {
  const requestId = str(input, 'requestId');
  const found = ctx.sim.sessions.findBlock(requestId);
  if (!found) fail('tool.input_not_pending', requestId);
  const { log, stored, index, block } = found;
  if (block.type === 'decision') {
    if (block.resolvedOptionId) fail('tool.input_already_answered', requestId);
    const optionId = typeof input.optionId === 'string' ? input.optionId : '';
    if (!block.options.some((option) => option.id === optionId))
      fail('tool.input_invalid', requestId);
    ctx.sim.sessions.updateBlock(
      log,
      stored,
      index,
      { ...block, resolvedOptionId: optionId },
      'user',
    );
  } else if (block.type === 'form') {
    if (block.submitted) fail('tool.input_already_answered', requestId);
    if (input.values === undefined || missing(block, record(input.values)))
      fail('tool.input_invalid', requestId);
    ctx.sim.sessions.updateBlock(log, stored, index, { ...block, submitted: true }, 'user');
  }
  return result({ ok: true as const }, ctx.kernel.head);
}

export const toolHandlers: MockHandlers = {
  'toolInputs.answer': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'toolInputs.answer', () => answer(input, ctx)),
};
