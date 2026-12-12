import { fail, optionalKey, str } from '../kernel';
import type { MockHandlers } from './types';

/**
 * `toolInputs.answer` (L08 §3): the mock's scripts raise no `ask_user` or `request_decision`
 * input, so every request id is not pending. Decision and form blocks of the web fixtures are
 * answered in the chat store until it moves to this procedure (R-b).
 */
export const toolHandlers: MockHandlers = {
  'toolInputs.answer': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'toolInputs.answer', () =>
      fail('tool.input_not_pending', str(input, 'requestId')),
    ),
};
