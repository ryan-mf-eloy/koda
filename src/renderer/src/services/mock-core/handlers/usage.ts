import type { MockHandlers } from './types';

/** `usage.today` (L21 §3): the tokens of the mock's scripted runs; money is unknown. */
export const usageHandlers: MockHandlers = {
  'usage.today': (_input, ctx) => ctx.sim.usage.today(),
};
